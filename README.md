# Krikbuzz Live

Krikbuzz Live is a mobile-friendly cricket match centre. The demo has a live scoreboard and ball-by-ball feed, sign-up and login, PostgreSQL migrations, and a Railway build configuration.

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

Create a fan account through **Sign up** with any test email and a password of at least 12 characters. To provision a test admin, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` and run `npm run db:migrate` again. Use a dedicated address that has never signed up as a fan. Set `DEMO_FAN_EMAIL` and `DEMO_FAN_PASSWORD` in the same way to seed a demo fan login. Existing accounts keep their roles and password hashes when migrations run again. Production credentials belong in Railway Variables.

With the built app and a test database running, use `node --env-file-if-exists=.env --test tests/contract/*.test.mjs` to check health, account creation, login, logout and role enforcement. Run `npm test` with the app running to include the cricket-rule and ball-history tests. Run `npm run test:unit` to check cricket rules without a running server. The admin test skips unless both admin variables are present. Set `TEST_BASE_URL` for a different app URL. Contract checks create test accounts, so point them at a disposable database.

## Watch the demo

Open the home page and look for **Demo match**. While the API is running, the simulator bowls about every two seconds. The teams play five overs each. An innings can finish early if the batting side loses ten wickets or reaches its target. After the second innings, the page shows the winner and a one-minute countdown. The next match then starts by itself and continues the same delivery sequence. If nobody is watching, it waits for the next visit to the page or a request for the match list or ball history. `MATCH_BREAK_SECONDS` changes the length of the break, which is useful for local tests.

The score shows runs, wickets, overs, and run rate. The browser loads the recent scorecard once and opens `/ws?matchId=demo&since=<seq>`. After a disconnect, it shows the previous score and reconnects with the last applied sequence. The server sends missed balls in order before resuming live updates. Use `GET /api/matches/demo/balls?since=0` to read the stored deliveries, or pass the sequence you last received for incremental results. 

Choose **Scorecard** above the ball feed for each batter’s and bowler’s figures. `GET /api/matches/demo/scorecard` returns the same figures for the current match. **Run chart** compares the runs in each over. The player of the match has the most points: one per run and 20 per wicket.

The link preview in `web/index.html` uses the full public address, so update it if the site moves.

## Run the match as an admin

Log in with the admin account and open **Admin**, which replaces **Predict**. **Automatic** bowls by itself, with 2 to 30 seconds between balls. **Manual** waits for the admin to bowl a chosen or random ball, and goes back to Automatic after 10 minutes without one. When a match ends, **Start match now** skips the break by bowling the first ball of the next match. These settings affect everyone watching. Set the match back to Automatic and 2 seconds before running the live or load tests, which expect a steady match. The same controls are available through the [admin API](PROJECT_PLAN.md#-required-api-contract).

`tests/contract/control.test.mjs` needs only `DATABASE_URL`. `tests/contract/match-break.test.mjs` also needs `REDIS_URL`. The two admin browser tests need `ADMIN_EMAIL` and `ADMIN_PASSWORD`. They pause the match they run against, and one bowls it to the end.

## Predict an over

Signed-in fans pick `0-5`, `6-10` or `11+` runs for the next over. The first delivery locks the over, even if it is a wide or no-ball. Totals include extras. The right range earns 10 points, an adjacent range 3, and any other pick 0. If an innings ends partway through an over, the runs made in that over count. Predictions for overs that were never bowled are voided.

`tests/contract/predictions-db.test.mjs` checks scoring and the lock race in a temporary PostgreSQL schema. It skips unless `DATABASE_URL` is set, so load `.env` as shown above.

## Chat and AI

Create a Gemini API key in Google AI Studio and set `GEMINI_API_KEY` in `.env` or Railway Variables. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. Without a key, commentary shows facts only, common questions still work, and chat posts return `503` because messages can’t be reviewed.

- **Chat** allows five attempts per fan in any 10 seconds. Abuse returns `422` and extra attempts return `429`.
- **Commentary** calls Gemini only for wickets, fours and sixes while a fan is connected, up to five times a minute per replica. Other balls get a factual line, which leaves the request limit for chat and questions.
- **Ask the match** is open to guests, with up to 20 questions per minute from one address.

To try these features without a key, run `PORT=4010 node tests/support/fake-gemini.mjs` and start the app with `GEMINI_API_KEY=fake GEMINI_API_URL=http://127.0.0.1:4010`. `tests/contract/chat-ai.test.mjs` needs only `DATABASE_URL`.

## Check WebSocket delivery

Run `npm run test:load` against the running app on port 3000. Set `TEST_BASE_URL` to the public HTTPS origin to repeat the check over WSS. The script opens 50 clients, disconnects five for three deliveries, reconnects them with their own cursors, and verifies the order of replay and subsequent live balls. It measures live latency from the server's delivery timestamp to client receipt. Keep the test machine's clock synchronized with the server when testing a remote deployment.

The unit suite also pauses a history read, injects concurrent updates, and verifies replay across multiple pages.

## Run two replicas

One instance needs no Redis. To run more, set `REDIS_URL` to the same Redis for all of them. PostgreSQL elects one instance to bowl, and another takes over if it stops.

`tests/contract/replicas.test.mjs` starts two servers, crashes the leader, and repeats the check without Redis. It needs `DATABASE_URL`, and `REDIS_URL` for the first part. On Railway, add a private Redis service, set `REDIS_URL` on the app, and raise the app to two replicas. Then run `npm run test:replicas` with `TEST_BASE_URL` set to the public address.

## Alerts, offline use and voice

- **Wicket alerts** need a VAPID key pair. Run `npx web-push generate-vapid-keys`, then set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a contact address such as `mailto:you@example.com`). Keep the same pair across deploys, because changing it turns off existing alerts. Without the keys, the app says alerts aren’t available.
- **Offline scorecard** works after one online visit, using the built app over HTTPS or on `localhost`. The Vite dev server doesn’t register the service worker.
- **Voice questions** use the browser’s own speech recognition, which may send audio to the browser maker’s service. Browsers without it show the text field only.

## Browser checks

Run `npm run test:e2e` against the running app. It uses your installed Chrome, or the Chromium browser at `BROWSER_PATH`. It audits accessibility with axe, signs up and predicts using only the keyboard, checks error recovery, and confirms the feed catches up after going offline. Screenshots go to `test-results/`.

`tests/contract/restart.test.mjs` starts and stops the built server to confirm that data survives and the match resumes. It needs `DATABASE_URL`.

To check the deployed app, set its address first. These checks create test accounts there, and the prediction checks add them to the public leaderboard.

```sh
export TEST_BASE_URL=https://your-app.up.railway.app
npm run test:e2e
npm run test:load
npm run test:replicas   # after enabling the second replica
node --test tests/contract/{phase1,live-match,websocket,predictions}.test.mjs
```

## Railway

Connect the public GitHub repository to a Railway app service and add private PostgreSQL. Reference the PostgreSQL service’s private `DATABASE_URL` in the app service. `Dockerfile` builds both packages into one image. `railway.toml` runs migrations before release and checks `/api/health`. On Hobby, keep app sleeping disabled and generate a public domain. See [the project plan](PROJECT_PLAN.md) for the full deployment sequence.

## Feature status

| Feature | Status |
|---|---|
| React and Express app, health check and database migrations | Implemented in Phase 1 and checked on the live app |
| Fan sign-up, login, logout and admin role guard | Implemented in Phase 1 and checked on the live app |
| Automatic live simulation, scoreboard and ordered HTTP ball history | Implemented in Phase 2 and checked on the live app |
| WebSocket fan-out, reconnect replay and 50-client check | Implemented in Phase 3 and checked on the live app |
| Predictions, over settlement and live leaderboard | Implemented in Phase 4 and checked on the live app |
| Fan chat, AI commentary and Ask the match | Implemented in Phase 5 and tested locally with a fake Gemini server. Checked on the live app with real Gemini. |
| Loading and error states, keyboard use and accessibility | Implemented in Phase 6 and checked on the live app |
| Redesigned phone and desktop interface | All browser tests pass locally. On the live app, the seven that don’t create an account pass. |
| Admin screen: automatic or manual bowling, time between balls, chosen results | Tested locally with two processes and in Chrome. Manual mode, a chosen result and the return to automatic checked on the live app. |
| Match ending: winner screen, one-minute break and **Start match now** | Tested locally with two processes and in Chrome. The winner screen, countdown and automatic restart checked on the live app. |
| Full scorecard: batting, bowling, extras and fall of wickets | Tested locally and checked on the live app |
| Four, six and wicket moments, run chart, player of the match, prediction result message and link preview | Tested locally in Chrome. All except the prediction message checked on the live app. |
| Smoother sign-up, sign-in, sideways phone layout, loading and waiting states | Tested locally in Chrome |
| Redis fan-out, simulator failover and innings recaps | Implemented in Phase 7 and tested locally with two processes. Recaps and event sharing between two Railway replicas checked on the live app. A redeploy handed the live match to new replicas with no missed balls; a sudden crash was tested locally. |
| Wicket alerts, offline scorecard and voice questions | Implemented in Phase 8. All three checked on the live app. |
| Public GitHub repo | [gaurav703/krikbuzz-live](https://github.com/gaurav703/krikbuzz-live) |
| Live app | [krikbuzz-live-production-0505c990.up.railway.app](https://krikbuzz-live-production-0505c990.up.railway.app) |

## AI usage log

- Codex helped create the project plan, user guide, Phase 1 scaffold, auth and migration code, and contract checks.
- Codex helped implement the Phase 2 simulator, live scorecard, ball history, and verification.
- Codex helped build and test the Phase 3 WebSocket hub, browser reconnect logic, and load script.
- Claude Code helped build and test the Phase 4 predictions, settlement and leaderboard, and wrote `CLAUDE.md` and the task tracker.
- Claude Code helped build and test the Phase 5 chat, moderation, commentary and grounded Q&A.
- Claude Code helped improve accessibility and error states in Phase 6, and wrote the browser and restart tests.
- Claude Code helped build and test the Phase 7 Redis fan-out, leader election and innings recaps.
- Claude Code helped build and test the Phase 8 wicket alerts, offline scorecard and voice input.
- Claude Code ran the live checks, including alerts and voice in a normal Chrome browser, and limited AI commentary so chat and questions keep working within Gemini’s request limit.
- Claude Code designed and built the scoreboard interface for phones and desktop, and updated the browser tests for it.
- Claude Code designed, built and tested the admin match controls and connection heartbeat.
- Claude Code designed, built and tested the winner screen and the break between matches.
- Claude Code designed, built and tested the full scorecard.
- Claude Code designed, built and tested the boundary and wicket moments, run chart, player of the match, prediction result message and link preview.
- Claude Code reviewed the app as a guest, fan and admin, then fixed and tested ten usability problems.
- At runtime the app uses Gemini to moderate chat, choose three innings highlights, write a short reaction to wickets, fours and sixes, and choose which stored stat answers a question.
