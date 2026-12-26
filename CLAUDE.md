# Krikbuzz Live

Mobile-first cricket match centre. Each Node.js replica serves the React app, the REST API and `/ws`. One elected replica runs the simulator for the `demo` match. PostgreSQL stores everything and Redis shares live events between replicas.

- [PROJECT_PLAN.md](PROJECT_PLAN.md): phases, exact API contract, acceptance checks and task tracker. Read the relevant phase before starting a feature.
- [ARCHITECTURE.md](ARCHITECTURE.md): data model, delivery flow, replay design and trade-offs.

## Commands

Requires Node 24.9+ (Node 24 only) and PostgreSQL. Copy `.env.example` to `.env` first.

```sh
npm run typecheck    # server and web
npm run build        # typecheck, then server/dist and web/dist
npm run db:migrate   # runs server/dist, so build first
npm start            # built app on port 3000
npm run dev:api      # API with watch; needs a migrated database
npm run dev:web      # Vite, proxies /api and /ws to port 3000
npm run test:unit    # no server needed
npm test             # unit and contract tests; needs the built app running
npm run test:e2e     # installed Chrome; needs the app running
npm run test:replicas  # needs two replicas behind TEST_BASE_URL
npm run test:load    # 50-client WebSocket check; needs the app running
```

- Contract tests create accounts, so use a disposable database. Set `TEST_BASE_URL` to test another origin.
- Database tests create a temporary schema through `tests/support/schema.mjs` and skip unless `DATABASE_URL` is set. AI tests never call Gemini; use `tests/support/fake-gemini.mjs` to run the app without a key.
- The admin test skips unless `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set. Load them for a direct run with `node --env-file-if-exists=.env --test tests/contract/*.test.mjs`.

## Code conventions

- ES modules throughout. Server code runs directly in Node through type stripping, so use `.ts` extensions in relative imports and avoid syntax that needs compiling, such as enums and parameter properties.
- Tests use the built-in `node:test` runner in `.test.mjs` files. Browser tests use `playwright-core` with axe. The plan mentions Vitest and Supertest, but they are not installed.
- Use parameterized SQL through `pg`. There is no ORM.
- Add schema changes as a new numbered file in `db/migrations/`. Never edit a migration that has been applied.

## Rules to preserve

- Send live events through `bus` in `server/src/realtime/bus.ts`, not `hub`, so every replica gets them.
- Commit a delivery and its score in one transaction, then publish it. Never broadcast before the commit.
- `seq` increases by one per delivery and never resets, including across innings, matches and restarts. Clients treat any gap as an error.
- Automatic and admin deliveries both go through `simulateDemoBall`, which locks the match row.
- Replay sends missed balls in order before live balls, with no gaps or duplicates.
- Keep API paths, methods, field names and the `0-5`, `6-10`, `11+` buckets exactly as the plan's contract specifies.
- Check roles on the server from stored data. Store only the digest of session tokens.
- AI must never delay ball delivery. Compute stats in SQL or code, and refuse questions the stored data can't answer.
- Keep secrets out of Git and the web build. Add new variable names to `.env.example`.

## When finishing a task

1. Run the typecheck and relevant tests.
2. Update the tracker in `PROJECT_PLAN.md`. Mark **Tested** only with recorded evidence and **Live** only after checking the public URL.
3. Update the feature status and AI usage log in `README.md`, and `ARCHITECTURE.md` if the design changed.
