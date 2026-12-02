# Elite Force FC

## Run locally (Windows / VS Code)
Install Node.js 22.13 or newer. Extract the ZIP, open this folder in VS Code, and run in its terminal:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```
Open http://localhost:5173. Admin: http://localhost:5173/admin. Local initial credentials: admin / LocalAdmin123! (change before first startup for your own installation). The API runs on port 3001. SQLite is created automatically in data/.

## How to use
1. Sign in, rename teams if necessary. Groups A,B,F,E belong to Table 1; C,D,H,G to Table 2.
2. Create fixtures manually or generate all 36 group fixtures and assign dates. Dates use Nigerian time (WAT). No actual match dates or results have been invented.
3. Enter final scores. Standings are recalculated from completed group matches, so edits never double-count.
4. After all 36 group matches, click Generate next knockout stage. Table 1 winner plays Table 2 runner-up and vice versa. Schedule both semifinals, enter results, then generate the final. Drawn knockout matches require a penalty winner.
5. Final result displays the champion on the homepage.

Ranking: points, goal difference, goals scored. Exact ties are displayed in alphabetical ID order provisionally; advancement is blocked if an exact tie affects semifinal seeding. No tie-break adjudication UI is implemented; agree on rules and extend server/league.js and the advancement logic before using a tied competition. Earlier stages lock once the next stage is generated. No reset UI is provided. Back up the database before administrative changes.

## Files to edit
- src/main.tsx: React pages and admin forms
- src/style.css: colors and layout
- server/index.js: Express routes, SQLite and authentication
- server/league.js: points and ranking calculations
- render.yaml: deployment configuration

## GitHub
```bash
git init
git add .
git commit -m "Initial Elite Force FC application"
git branch -M main
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
```
Never commit .env or data/. After npm install, commit package-lock.json.

## Render
Create a GitHub repository, push, then create a Render Blueprint using render.yaml. Set a strong ADMIN_PASSWORD (12+ characters) when prompted. JWT_SECRET is generated. The configuration requests a paid web service and persistent disk; verify current Render pricing before deploying. Free services have ephemeral storage and can lose SQLite data, so they are unsuitable for reliable competition records. The build serves React and Express from one URL. The admin password is seeded only when the account is first created; changing the environment variable later does not rotate the existing password. Use a strong initial password and keep backups of league.sqlite. For local production testing: npm run build then npm start.

## Verification
Run npm test for the standings unit tests. Dependency installation, TypeScript build and full browser/API integration testing were not possible in the generation environment because dependencies were unavailable. Verify these locally before publishing. This is a single-competition implementation, without player-level goal scorers or team logo uploads.

Three-leg update: existing group results are preserved. Click Generate all group fixtures to add missing third-leg fixtures. If knockout fixtures already exist, group generation remains locked; contact the developer before changing the competition.
