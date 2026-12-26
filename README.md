# Krikbuzz Live

Krikbuzz Live is a mobile-friendly cricket match centre. The Phase 1 starter includes a React landing page, sign-up and login, PostgreSQL migrations, and a Railway build configuration.

## Run locally

Install Node.js 24.9 or newer in the Node 24 series and start a PostgreSQL database. You can use your existing PostgreSQL instance or start one with Docker:

```sh
docker run --name krikbuzz-postgres -d -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=krikbuzz -e POSTGRES_PASSWORD=local-only-password \
  -e POSTGRES_DB=krikbuzz -v krikbuzz-pgdata:/var/lib/postgresql/data postgres:17
```

```sh
cp .env.example .env
npm ci
npm run build
npm run db:migrate
npm start
```

Set `DATABASE_URL` in `.env` if you use another database. Open `http://localhost:3000`. For frontend hot reload, run `npm run dev:api` and `npm run dev:web` in separate terminals. The Vite dev proxy expects the API on port 3000.

## Test logins and contract checks

Create a fan account through **Sign up** with any test email and a password of at least 12 characters. To provision a test admin, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` and run `npm run db:migrate` again. Use a dedicated address that has never signed up as a fan. Existing accounts keep their roles and password hashes when migrations run again. Production credentials belong in Railway Variables.

With the built app and a test database running, use `node --env-file-if-exists=.env --test tests/contract/*.test.mjs` to check health, account creation, login, logout and role enforcement. You can also run `npm test` with environment variables set in the shell. The admin test skips unless both admin variables are present. Set `TEST_BASE_URL` for a different app URL. Contract checks create test accounts, so point them at a disposable database.

## Railway

Connect the public GitHub repository to a Railway app service and add private PostgreSQL. Reference the PostgreSQL service’s private `DATABASE_URL` in the app service. `Dockerfile` builds both packages into one image. `railway.toml` runs migrations before release and checks `/api/health`. On Hobby, keep app sleeping disabled and generate a public domain. See [the project plan](PROJECT_PLAN.md) for the full deployment sequence.

## Feature status

| Feature | Status |
|---|---|
| React and Express starter, health check and database migrations | Phase 1 starter |
| Fan sign-up, login, logout and admin role guard | Phase 1 starter |
| Automatic live simulation, ball replay, predictions, chat and AI | Planned for later phases |
| Redis fan-out, innings summaries, wicket alerts, offline scorecard and voice input | Planned for later phases |
| Public GitHub repo and Railway URL | Pending |

`POST /api/matches/:id/simulate` rejects unauthorized requests. An authenticated admin reaches a `501` response until Phase 2 connects the simulator.

## AI usage log

- Codex helped create the project plan, user guide, Phase 1 scaffold, auth and migration code, and contract checks.
- The application’s Gemini integration is planned for a later phase.
