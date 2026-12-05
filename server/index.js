
import 'dotenv/config';
import express from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { db, all, get, run } from './db.js';
import { standings } from './standings.js';

// Environment configuration
const secret = process.env.JWT_SECRET;

if (
    !secret ||
    secret.length < 32 ||
    secret.startsWith('replace-with-')
) {
    throw Error('Configure JWT_SECRET in .env');
}

const app = express();

// Render reverse proxy configuration
if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Security middleware
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                imgSrc: ["'self'", 'https:', 'data:'],
                styleSrc: ["'self'", "'unsafe-inline'"]
            }
        }
    })
);

app.use(express.json({ limit: '64kb' }));

app.use('/api', (_, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

// Login rate limiter
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
        error: 'Too many login attempts. Please try again in 15 minutes.'
    }
});

// Administrator API rate limiter
const adminLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Too many requests. Please try again shortly.'
    }
});

// Validation helpers
const fail = (msg, status = 400) => {
    throw Object.assign(Error(msg), { status });
};

const str = (v, max = 200, required = true) => {
    if (
        typeof v !== 'string' ||
        v.trim().length > max ||
        (required && !v.trim())
    ) {
        fail('Invalid text field');
    }

    return v.trim();
};

const num = (v, min = 0, max = 999) => {
    if (!Number.isInteger(v) || v < min || v > max) {
        fail('Invalid number');
    }

    return v;
};

const flag = v => num(v, 0, 1);

const wrap = fn => (req, res, next) => {
    try {
        fn(req, res, next);
    } catch (e) {
        next(e);
    }
};

// Retrieve fixtures and match results
const matches = () =>
    all(`
        SELECT
            m.*,
            h.name AS home_name,
            a.name AS away_name
        FROM matches m
        JOIN teams h ON h.id = m.home
        JOIN teams a ON a.id = m.away
        ORDER BY kickoff DESC
    `);

// Public league API
app.get('/api/league', wrap((q, s) => {
    const teams = all('SELECT * FROM teams');
    const m = matches();
    const settings = get('SELECT * FROM settings');
    const table = standings(teams, m, settings);

    s.json({
        teams: teams.filter(t => t.active),
        matches: m,
        settings,
        table,
        notices: all(
            'SELECT * FROM notices WHERE published=1 ORDER BY id DESC'
        ),
        updated: get(
            'SELECT MAX(created) time FROM audit'
        ).time
    });
}));

// Administrator login
app.post('/api/login', loginLimiter, wrap((q, s) => {
    const email = str(q.body.email);
    const password = q.body.password;

    if (
        typeof password !== 'string' ||
        !password ||
        Buffer.byteLength(password) > 72
    ) {
        fail('Invalid credentials', 401);
    }

    const u = get(
        'SELECT * FROM users WHERE email=?',
        email
    );

    if (
        !u ||
        !u.active ||
        !bcrypt.compareSync(password, u.password)
    ) {
        fail('Invalid credentials', 401);
    }

    const token = jwt.sign(
        { sub: String(u.id) },
        secret,
        {
            expiresIn: '2h',
            algorithm: 'HS256'
        }
    );

    s.json({
        token,
        role: u.role
    });
}));

// Protected administrator authentication
app.use('/api/admin', wrap((q, s, next) => {
    let claims;

    try {
        const authorization = q.headers.authorization || '';

        claims = jwt.verify(
            authorization.replace(/^Bearer /, ''),
            secret,
            {
                algorithms: ['HS256']
            }
        );
    } catch {
        fail('Sign in required', 401);
    }

    q.user = get(
        'SELECT id,email,role,active FROM users WHERE id=?',
        Number(claims.sub)
    );

    if (!q.user?.active) {
        fail('Account disabled', 403);
    }

    if (!['admin', 'superadmin'].includes(q.user.role)) {
        fail('Access denied', 403);
    }

    next();
}));

app.use('/api/admin', adminLimiter);

// Administrator dashboard
app.get('/api/admin/data', wrap((q, s) => {
    s.json({
        user: q.user,

        teams: all('SELECT * FROM teams'),

        matches: matches(),

        notices: all(
            'SELECT * FROM notices ORDER BY id DESC'
        ),

        audit: all(`
            SELECT a.*, u.email
            FROM audit a
            JOIN users u ON u.id = a.actor
            ORDER BY a.id DESC
            LIMIT 200
        `),

        users: q.user.role === 'superadmin'
            ? all('SELECT id,email,role,active FROM users')
            : [],

        settings: get('SELECT * FROM settings')
    });
}));

// Super administrator permission
const owner = q => {
    if (q.user.role !== 'superadmin') {
        fail('Owner permission required', 403);
    }
};

// Database transactions and audit logging
function change(q, entity, id, fn, reason = '') {
    db.exec('BEGIN IMMEDIATE');

    try {
        const old = id
            ? get(`SELECT * FROM ${entity} WHERE id=?`, id)
            : null;

        if (id && !old) {
            fail('Record not found', 404);
        }

        const result = fn(old);

        const key = id || Number(result.lastInsertRowid);

        const fresh = get(
            `SELECT * FROM ${entity} WHERE id=?`,
            key
        );

        const safe = x => {
            if (!x) return null;

            const { password, ...rest } = x;

            return rest;
        };

        run(`
            INSERT INTO audit(
                actor,
                action,
                entity,
                entity_id,
                old_data,
                new_data,
                reason
            )
            VALUES(?,?,?,?,?,?,?)
        `,
            q.user.id,
            id ? 'update' : 'create',
            entity,
            key,
            JSON.stringify(safe(old)),
            JSON.stringify(safe(fresh)),
            reason
        );

        db.exec('COMMIT');

        return safe(fresh);

    } catch (e) {
        db.exec('ROLLBACK');
        throw e;
    }
}

// Team management
app.post('/api/admin/teams', wrap((q, s) => {
    const b = q.body;

    const id = b.id
        ? num(b.id, 1, 1e9)
        : 0;

    const name = str(b.name);

    const manager = str(
        b.manager || '',
        200,
        false
    );

    const division = str(
        b.division || '',
        100,
        false
    );

    const badge = str(
        b.badge || '',
        1000,
        false
    );

    const active = flag(b.active ?? 1);

    if (badge && !/^https:\/\//i.test(badge)) {
        fail('Badge must be an HTTPS URL');
    }

    s.json(
        change(q, 'teams', id, () => {
            if (id) {
                return run(`
                    UPDATE teams
                    SET name=?,
                        manager=?,
                        division=?,
                        badge=?,
                        active=?
                    WHERE id=?
                `,
                    name,
                    manager,
                    division,
                    badge,
                    active,
                    id
                );
            }

            return run(`
                INSERT INTO teams(
                    name,
                    manager,
                    division,
                    badge,
                    active
                )
                VALUES(?,?,?,?,?)
            `,
                name,
                manager,
                division,
                badge,
                active
            );
        })
    );
}));

// Fixture management
app.post('/api/admin/matches', wrap((q, s) => {
    const b = q.body;

    const id = b.id
        ? num(b.id, 1, 1e9)
        : 0;

    const week = num(b.week, 1, 999);
    const home = num(b.home, 1, 1e9);
    const away = num(b.away, 1, 1e9);

    if (
        home === away ||
        !get(
            'SELECT id FROM teams WHERE id=? AND active=1',
            home
        ) ||
        !get(
            'SELECT id FROM teams WHERE id=? AND active=1',
            away
        )
    ) {
        fail('Choose two different active teams');
    }

    const date = new Date(b.kickoff);

    if (!Number.isFinite(+date)) {
        fail('Invalid kickoff');
    }

    const status = b.status || 'Scheduled';

    const allowedStatuses = [
        'Scheduled',
        'Live',
        'Postponed',
        'Cancelled',
        'Abandoned'
    ];

    if (!allowedStatuses.includes(status)) {
        fail('Invalid status');
    }

    const venue = str(b.venue || 'Online');

    s.json(
        change(q, 'matches', id, old => {
            if (old?.status === 'Completed') {
                fail('Use result correction');
            }

            if (id) {
                return run(`
                    UPDATE matches
                    SET week=?,
                        home=?,
                        away=?,
                        kickoff=?,
                        venue=?,
                        status=?
                    WHERE id=?
                `,
                    week,
                    home,
                    away,
                    date.toISOString(),
                    venue,
                    status,
                    id
                );
            }

            return run(`
                INSERT INTO matches(
                    week,
                    home,
                    away,
                    kickoff,
                    venue,
                    status
                )
                VALUES(?,?,?,?,?,?)
            `,
                week,
                home,
                away,
                date.toISOString(),
                venue,
                status
            );
        })
    );
}));

// Match results and corrections
app.post('/api/admin/results', wrap((q, s) => {
    const b = q.body;

    const id = num(b.id, 1, 1e9);
    const hs = num(b.hs);
    const ascore = num(b.ascore);

    const reason = str(
        b.reason || '',
        1000,
        false
    );

    s.json(
        change(q, 'matches', id, old => {
            if (
                old.status === 'Completed' &&
                !reason
            ) {
                fail('Correction reason required');
            }

            if (
                ['Cancelled', 'Abandoned'].includes(old.status)
            ) {
                fail('Reopen fixture before publishing');
            }

            return run(`
                UPDATE matches
                SET hs=?,
                    ascore=?,
                    status='Completed',
                    published=?
                WHERE id=?
            `,
                hs,
                ascore,
                new Date().toISOString(),
                id
            );
        }, reason)
    );
}));

// Announcement management
app.post('/api/admin/notices', wrap((q, s) => {
    const b = q.body;

    const id = b.id
        ? num(b.id, 1, 1e9)
        : 0;

    const title = str(b.title);
    const body = str(b.body, 10000);
    const published = flag(b.published ?? 1);

    s.json(
        change(q, 'notices', id, () => {
            if (id) {
                return run(`
                    UPDATE notices
                    SET title=?,
                        body=?,
                        published=?
                    WHERE id=?
                `,
                    title,
                    body,
                    published,
                    id
                );
            }

            return run(`
                INSERT INTO notices(
                    title,
                    body,
                    published
                )
                VALUES(?,?,?)
            `,
                title,
                body,
                published
            );
        })
    );
}));

// Administrator account management
app.post('/api/admin/users', wrap((q, s) => {
    owner(q);

    const b = q.body;

    const id = b.id
        ? num(b.id, 1, 1e9)
        : 0;

    const email = str(b.email);
    const role = b.role;
    const active = flag(b.active ?? 1);

    if (
        !['admin', 'superadmin'].includes(role) ||
        !/^\S+@\S+\.\S+$/.test(email)
    ) {
        fail('Invalid account');
    }

    if (id === q.user.id) {
        fail('Cannot change own account');
    }

    let hash = null;

    if (!id || b.password) {
        const p = str(b.password, 72);

        if (
            p.length < 12 ||
            Buffer.byteLength(p) > 72
        ) {
            fail('Password must be at least 12 characters and no more than 72 bytes');
        }

        hash = bcrypt.hashSync(p, 12);
    }

    s.json(
        change(q, 'users', id, old => {
            if (id) {
                return run(`
                    UPDATE users
                    SET email=?,
                        role=?,
                        active=?,
                        password=?
                    WHERE id=?
                `,
                    email,
                    role,
                    active,
                    hash || old.password,
                    id
                );
            }

            return run(`
                INSERT INTO users(
                    email,
                    role,
                    active,
                    password
                )
                VALUES(?,?,?,?)
            `,
                email,
                role,
                active,
                hash
            );
        })
    );
}));

// Competition settings
app.post('/api/admin/settings', wrap((q, s) => {
    owner(q);

    const b = q.body;

    s.json(
        change(q, 'settings', 1, () => {
            return run(`
                UPDATE settings
                SET name=?,
                    season=?,
                    win=?,
                    draw=?,
                    loss=?
                WHERE id=1
            `,
                str(b.name),
                str(b.season),
                num(b.win, 0, 20),
                num(b.draw, 0, 20),
                num(b.loss, 0, 20)
            );
        })
    );
}));

// Unknown API routes
app.use('/api', (q, s) => {
    s.status(404).json({
        error: 'API endpoint not found'
    });
});

// Serve the React production build
app.use(express.static(path.resolve('dist')));

// React Router fallback
app.get('*', (q, s) => {
    s.sendFile(path.resolve('dist/index.html'));
});

// Global JSON error handler
app.use((e, q, s, next) => {
    if (s.headersSent) {
        return next(e);
    }

    const conflict = String(e.message).includes(
        'UNIQUE constraint'
    );

    if (!e.status && !conflict) {
        console.error(e);
    }

    const status = e.status || (conflict ? 409 : 500);

    s.status(status).json({
        error: e.status
            ? e.message
            : conflict
                ? 'Duplicate record'
                : 'Server error'
    });
});

// Start server
const PORT = process.env.PORT || 3001;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`League server ready on port ${PORT}`);
});
