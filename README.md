# Bigdaddy eFootball League
Full-stack implementation of the supplied blueprint. Node.js 22.13+ (built-in SQLite), npm, React/TypeScript/Vite, Tailwind, Recharts, Express, JWT and bcrypt.

## Windows / VS Code quick start
1. Extract ZIP and open the project folder in VS Code.
2. Run `npm install` in its terminal (internet required).
3. Run `Copy-Item .env.example .env` in PowerShell (macOS/Linux: `cp .env.example .env`).
4. Edit `.env`: set your own admin email, unique password (12–72 bytes), and random JWT secret. Generate a secret with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
5. Run `npm run setup` to create the owner account and database.
6. Run `npm run dev` and open http://localhost:5173. API runs on port 3001; keep that port in development.
7. Open Admin, sign in with the credentials you configured, add teams, create fixtures and publish scores. No fake competition records are included.

## Production build
`npm run build` then `npm start`; open http://localhost:3001. Deploy behind HTTPS with a persistent writable data directory, environment secrets and backups. Do not expose the SQLite file or .env. Remove ADMIN_PASSWORD from environment after setup. Use one application instance for this SQLite deployment. JWT is kept in memory, so refresh or leaving the admin page requires signing in again; expiry is two hours. Sign-out clears the client token, not previously copied tokens.

## Scope and assumptions
Single league, admin-only scores, configurable points, ties share rank after points/GD/GF. Fixtures are unique by matchweek and ordered home/away pair. Timezone Africa/Lagos. Deactivation preserves historical matches. Badge input uses HTTPS image URLs rather than file uploads. Owner creates accounts directly instead of email invitations; owner can reset other accounts' passwords. No MFA, email reset, CAPTCHA, live score streaming, player submissions, knockout bracket, or automated backups. Public pages poll every 30 seconds. Before production, verify security, configure HTTPS and backups, and run browser and API integration tests. Standings unit tests: `npm test`. Dependencies could not be installed in the build environment, so full frontend build and end-to-end tests are not verified.
