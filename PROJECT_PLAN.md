# 🏏 Krikbuzz Live project plan

**India AI Open Round 2 · Full Stack Developer · Solo build**  
**Submission deadline** — Sunday, 27 December 2026 at 11:59 PM IST  
**Hosting deadline** — Keep the public demo running through 31 January 2027.

Build a mobile-first cricket match centre. A simulator continuously drives the `demo` match. Fans open a mobile-friendly web app in their browser to see live scores and commentary, predict the next over, chat, and ask questions about the match. This build includes both good-to-have features and all three bonuses from the brief. The live project and the 20-minute code walkthrough each account for 50% of the round score. AI tools are allowed, and you need to understand the code you ship.

Source: India AI Open Round 2 problem statement and submission checklist supplied with the assignment.

## 📋 Phase-wise task tracker

Last updated 27 December 2026. **46 of 50 tasks done.** ✅ done · 🟡 in progress · ⬜ not started

A checked task is finished in the repo or has recorded evidence. The [task completion tracker](#-task-completion-tracker) records what is tested and live for each feature. Update the counts here when you check off a task.

| Phase | Status | Done | Next task |
|---|---|:---:|---|
| Phase 1: Repository, auth and deployment shell | ✅ Done | 8/8 | None |
| Phase 2: Simulator and scoreboard | ✅ Done | 5/5 | None |
| Phase 3: WebSockets and replay | ✅ Done | 4/4 | None |
| Phase 4: Predictions and leaderboard | ✅ Done | 6/6 | None |
| Phase 5: Chat and grounded AI | ✅ Done | 7/7 | None |
| Phase 6: Product quality and live verification | ✅ Done | 5/5 | None |
| Phase 7: Redis and innings summaries | ✅ Done | 5/5 | None |
| Phase 8: Web app bonuses | ✅ Done | 5/5 | None |
| Phase 9: Release and submission | 🟡 In progress | 1/5 | Finish the live sign-up, prediction and accessibility checks |

### ✅ Phase 1 tasks: Repository, auth and deployment shell

- [x] Project scaffold, Dockerfile and `railway.toml`
- [x] Database migrations and `GET /api/health`
- [x] Sign-up, login, logout and expiring sessions
- [x] Server-side admin check and admin provisioning
- [x] Seed a demo fan login from environment variables
- [x] Run the auth contract tests with admin credentials and record the output
- [x] Confirm the GitHub repository is public
- [x] Deploy to Railway with PostgreSQL and check the public health URL

### ✅ Phase 2 tasks: Simulator and scoreboard

- [x] Cricket rules, extras, innings rollover and unit tests
- [x] Two-second simulator with transactional writes and restart recovery
- [x] Match list, ball history and admin simulation endpoints
- [x] Mobile scoreboard and ball feed
- [x] Verify on the public URL

### ✅ Phase 3 tasks: WebSockets and replay

- [x] Match rooms, ordered replay, heartbeat and send limits
- [x] Browser reconnect with backoff, de-duplication and gap recovery
- [x] 50-client load test run locally
- [x] Repeat the 50-client test over public WSS

### ✅ Phase 4 tasks: Predictions and leaderboard

- [x] Prediction endpoint with validation, over lock and duplicate rejection
- [x] Over settlement with 10/3/0 scoring, safe to retry
- [x] Incomplete overs score the runs made; overs never bowled are voided
- [x] Leaderboard endpoint and live updates
- [x] Prediction form and leaderboard UI
- [x] Tests for scoring, duplicates and the lock race

### ✅ Phase 5 tasks: Chat and grounded AI

- [x] Gemini adapter with timeouts and environment variables
- [x] Chat endpoint, five-per-10-seconds limit and moderation
- [x] Chat broadcast, recent messages and chat UI
- [x] Background commentary with retries and a factual fallback
- [x] Grounded Q&A endpoint, refusals and question UI
- [x] Tests for `422`, `429`, AI outage, missing data and prompt injection
- [x] Verify commentary, moderation and Q&A with a real Gemini key

### ✅ Phase 6 tasks: Product quality and live verification

- [x] Loading, empty, error and retry states in every panel
- [x] Mobile layout, keyboard and automated accessibility checks
- [x] Local restart test keeps data and resumes the simulator
- [x] Mandatory features checked in incognito on the public URL
- [x] Production restart keeps data and resumes the simulator

### ✅ Phase 7 tasks: Redis and innings summaries

- [x] Redis fan-out for ball, commentary, chat and leaderboard events
- [x] Simulator leader election with a PostgreSQL advisory lock
- [x] Two local server processes tested for reconnect, failover and a Redis outage
- [x] Two Railway replicas tested for reconnect and failover
- [x] Three-highlight innings summary, checked against stored stats

### ✅ Phase 8 tasks: Web app bonuses

- [x] Wicket push notifications built
- [x] Offline scorecard PWA
- [x] Voice input for Ask the match
- [x] Receive a real wicket alert in a normal browser with the page closed
- [x] Ask a question with a real microphone

### 🟡 Phase 9 tasks: Release and submission

- [ ] Re-run live checks on the final two-replica release
- [ ] Usage alert, backup and billing checked through 31 January 2027
- [x] README, architecture document, user guide and AI usage log up to date
- [ ] Three-line submission written and walkthrough rehearsed
- [ ] Submitted before 27 December 2026 at 11:59 PM IST and confirmed in the portal

## 🧰 Recommended tech stack

| Layer | Choice | What it handles |
|---|---|---|
| Web client | React, TypeScript, Vite, CSS | Scoreboard, ball feed, prediction form, leaderboard, chat, AI Q&A |
| API and simulator | Node.js, TypeScript, Express | REST contract, auth, match rules, simulator and background jobs |
| Live events | `ws` with native browser WebSocket | Exact `/ws` contract, match rooms, ordered replay and fan-out |
| Persistence | PostgreSQL with `pg` and SQL migrations | Users, sessions, deliveries, score state, predictions, chat and AI jobs |
| Authentication | Password hashing with Argon2id, opaque Bearer sessions | Fan sign-up, login, expiry and server-side admin authorization |
| AI | Gemini API behind a server-side adapter | Commentary, chat moderation, intent selection for grounded Q&A, and innings summaries |
| Testing | Node’s built-in `node:test`, `playwright-core` with axe, `ws` load script | Rule tests, HTTP contract tests, browser checks and 50-client timing |
| Deployment | Railway Hobby, Docker, Railway-provided HTTPS domain | Serve React, Express, `/ws`, and the simulator from one app service. Run PostgreSQL and Redis as separate private services. |
| Scale-out | Redis pub/sub with PostgreSQL replay | Broadcast committed events across two WebSocket instances |
| Web app bonuses | Service worker, Web Push, browser speech recognition | Cache the scorecard, deliver wicket notifications, and accept spoken questions |

**Build choice.** Start with one app process and one database. This keeps one simulator in charge and makes ordered delivery simpler. Deploy a health endpoint early so hosting and credentials are tested while there’s time to fix them. Add Redis and a second app replica in Phase 7, then repeat the live replay and simulator checks before submission.

## 📁 Repository folder structure

Use one public GitHub repository for the frontend, backend, database migrations, tests, and documentation. This is the layout to create as each phase is built.

```text
krikbuzz-live/
├── web/                          React and Vite frontend
│   ├── index.html                 Frontend entry point
│   ├── vite.config.ts             Build and development settings
│   ├── public/                    PWA manifest and app icons
│   └── src/
│       ├── features/              Scoreboard, auth, predictions, chat, and Q&A
│       ├── lib/                   HTTP client, WebSocket reconnect, and score cache
│       └── service-worker.ts       Offline scorecard and wicket notifications
├── server/                        Express and the always-running simulator
│   ├── tsconfig.json              Backend TypeScript settings
│   └── src/
│       ├── index.ts               Starts HTTP, WebSockets, and the simulator
│       ├── routes/                Required API endpoints
│       ├── auth/                  Password hashing, sessions, and role checks
│       ├── cricket/               Delivery rules, scoreboard, and simulator
│       ├── realtime/              Match rooms, replay, and Redis pub/sub
│       ├── ai/                    Gemini, moderation, and grounded answers
│       ├── jobs/                  Commentary, innings recaps, and wicket push
│       └── db/                    PostgreSQL queries and migration runner
├── db/
│   └── migrations/                Versioned PostgreSQL schema changes
├── tests/
│   ├── unit/                      Cricket rules and prediction scoring
│   ├── contract/                  Required HTTP and WebSocket behavior
│   ├── e2e/                       Browser flows and offline checks
│   └── load/                      50-client WebSocket timing and replay checks
├── package.json                   Install, build, test, and start commands
├── package-lock.json              Locked dependencies
├── Dockerfile                     Railway production image
├── .env.example                   Environment variable names and local examples
├── .gitignore                     Excludes local secrets and generated files
├── CLAUDE.md                      Commands and coding rules for Claude Code
├── README.md                      Setup, test logins, feature status, and AI usage
├── ARCHITECTURE.md                Data model, event flow, and trade-offs
├── PROJECT_PLAN.md                Build phases and completion tracker
└── user.md                        Guide for fans using the web app
```

The Docker build packages the React frontend with Express. Railway serves the web app, API, and `/ws` from one public origin. PostgreSQL and Redis run as private Railway services. The repo contains the migrations and connection code for those services.

## 🚀 Feature-by-feature build phases

### 🔐 Phase 1 — Repository, database, auth and deployment shell

- Create the public GitHub repository after the eligibility cutoff of 21 December 2026 at 12:00 AM IST. Add `README.md`, `ARCHITECTURE.md`, `.env.example`, and `.gitignore`. Commit in small, understandable steps. Keep real credentials in environment variables.
- Create migrations for users, sessions, matches, innings, deliveries, predictions, chat messages, and background jobs. Deploy the shell using the Railway steps below and confirm `GET /api/health` works over the public HTTPS URL.
- **M1 Auth and roles.** Hash passwords at sign-up and return an expiring Bearer token plus safe user fields. Store only the session token digest. Assign `fan` at sign-up and provision `admin` separately. Check the role from stored data on the server for every simulation request. Seed a demo fan login through environment variables and document how to create an admin.
- **Done when** a freshly registered fan can log in, a missing or invalid token gets `401`, a signed-in fan gets `403` from the simulation endpoint, and an admin can use it once Phase 2 is connected.

### 🏏 Phase 2 — Cricket engine, simulator and scoreboard

- **M2 Live feed.** Seed the match as `demo`. A single simulator produces a delivery roughly every 2 seconds, loops through innings, and continues across rounds of the demo. After each match it shows the result for one minute, then starts the next match if anyone is watching. Keep the match ID stable and the delivery sequence increasing across innings, loops and restarts. Store each delivery and its score update in one transaction before broadcasting.
- Record batter, bowler, bat runs, extras, legal-ball flag, wicket outcome, innings and over. Add all runs to the team total. Advance the legal-ball counter only on legal deliveries. Show overs as completed overs plus balls, such as `4.2` for 26 legal deliveries. Calculate run rate as `runs × 6 ÷ legal deliveries` and handle zero legal balls. Use a deliberately small set of valid simulated wicket and extra outcomes.
- Implement `GET /api/matches`, incremental ball history and admin-only simulation. Send a scoreboard snapshot with each ball so the client can update directly. On restart, load the existing demo state before scheduling the next delivery.
- **Done when** deterministic tests cover a normal ball, wide, no-ball, wicket, over completion and innings rollover. Restart the app and confirm history persists, sequence numbers continue, and the live match resumes.

### 📡 Phase 3 — WebSockets and reconnect replay

- **M3 Realtime.** Open `/ws?matchId=demo&since=<lastSeq>`. Register the client for the match in replay mode and track the highest committed sequence while loading stored balls after `lastSeq`, ordered by `seq`. Send replay first, advance to that sequence, skip overlaps, then switch to live delivery. Use bounded send queues and a heartbeat for inactive or slow clients. Repeat the match-scoped replay query as needed if internally paginated.
- Store the last applied sequence in the browser. Reconnect with backoff and pass that sequence. De-duplicate repeated balls and use the REST history endpoint to recover gaps. Show connection and reconnect status in the UI.
- **Done when** 50 WebSocket clients on the public link receive every new ball within 1 second. Disconnect several clients for multiple balls, reconnect with their last applied sequence and verify they receive all missed balls exactly once in order before later live balls. Record client count, message loss and max delivery latency.

### 🎯 Phase 4 — Predictions and live leaderboard

- **M4 Predictions.** Show the next unstarted over and offer `0-5`, `6-10` and `11+`. Validate the innings and over on the server. Lock on the over’s first delivery, including an extra. Coordinate lock and submit in a database transaction and enforce a unique key per fan, match, innings and over.
- Settle completed overs once using their total runs including extras. Award 10 points for the correct bucket, 3 for an adjacent bucket, and 0 otherwise. Make settlement safe to retry and emit the updated leaderboard after commit. If an innings ends in an incomplete over, score the runs made in that over. Void predictions for overs that never started. The brief doesn’t specify this case.
- **Done when** valid early entries work, duplicate and late entries are rejected, exact and adjacent guesses score correctly, and connected fans see updated rankings after settlement.

### 💬 Phase 5 — Chat and grounded AI

- **M5 Chat.** Require a fan session to post. Validate message length and enforce five attempts per rolling 10 seconds per user, including concurrent requests. Run abuse moderation before saving or broadcasting. Return `422` for blocked abuse and `429` for rate limits. If moderation is unavailable, surface a retryable error so unreviewed messages aren’t published. Broadcast accepted chat to the match room and show recent approved messages when users join.
- **M6a Commentary.** Queue one job per committed ball and broadcast the ball immediately. Give the model only that delivery’s data. Validate the generated line against the supplied facts, or let the model select from server-generated lines with valid facts. Store the line keyed by ball sequence and send a separate commentary update. Retry transient errors and show a factual fallback if the model times out.
- **M6b Ask the match.** Map questions to supported queries such as top scorer, current score, leading wicket-taker or last over. Compute the answer in SQL or application code from the selected match or innings. Use constrained intent selection and format verified facts on the server. Return a clear refusal when the stored data can’t support an answer, including unrelated questions or requests for future outcomes.
- **Done when** accepted chat reaches another connected browser, abusive chat returns `422`, and the sixth attempt within 10 seconds gets `429`. Confirm normal commentary appears for every delivery with the live provider configured, a simulated outage leaves balls flowing, and Q&A handles a known stat, missing data and a prompt injection attempt.

### 📱 Phase 6 — Product quality and live verification

- **M7 Product quality.** Put the live score and connection status first on mobile. Provide loading, empty, error and retry states for each panel. Label inputs, use visible focus and usable tap targets, support keyboard-only flows, and announce major updates without reading every ball aloud.
- Test the exact contracts, cricket rules, reconnect ordering, auth boundaries and prediction concurrency. Verify the demo and required features in an incognito browser over HTTPS and WSS. Restart the production process and verify the database survives and simulation resumes.
- Finish the documentation, capture verification evidence and prepare the three-line submission and walkthrough. Use 27 December at 9:00 PM IST as a personal submission target to leave a buffer before the official deadline.

### 📈 Phase 7 — Redis scale-out and AI innings summaries

| Item | Build approach | Acceptance check |
|---|---|---|
| **G1 Redis scale-out** | Add a private Redis service and run two Railway app replicas. Publish committed ball, commentary, chat and leaderboard events so each replica can broadcast to its local sockets. Keep PostgreSQL as the durable source for ball replay. Use a PostgreSQL advisory lock on a dedicated session so only one simulator advances `demo`. | Verify clients on separate replicas see the same sequences and chat, catch up after reconnecting to the other replica, and keep receiving balls after the elected simulator stops. |
| **G2 AI innings summary** | Queue one job at innings close. Compute facts first and let the AI select or phrase exactly three grounded highlights. | Recap appears once and all facts match the completed innings. |

### 🎁 Phase 8 — All three web app bonuses

| Item | Build approach | Acceptance check |
|---|---|---|
| **Wicket push notifications** | Add an opt-in button and save Web Push subscriptions. Queue one send per subscription and wicket sequence after the delivery commits. Handle expired subscriptions and keep the private signing key in Railway Variables. | A subscribed browser receives one notification when a simulated wicket falls with the match page closed. |
| **Offline scorecard PWA** | Add a manifest and service worker. Cache the app shell and most recent score snapshot. Show the snapshot time and offline status. | Open the cached scorecard with the network disabled, then verify it catches up on reconnect. |
| **Voice Ask the match** | Feed browser speech recognition into the existing question input. Keep typing available, handle unsupported browsers and denied microphone permission, and let fans review the transcript before sending. | A supported browser submits a spoken question and gets the same grounded answer as typed input. |

### 🏁 Phase 9 — Final Railway release and submission

- Re-run the mandatory live checks on the final two-replica release. Verify both good-to-have features and all three bonuses from the public URL. Record the test browser, expected result, and evidence in the tracker.
- Confirm billing and storage headroom through 31 January. Verify the public domain stays the same after redeploy, then complete the submission checklist and walkthrough rehearsal.

## 🚆 Railway deployment steps

1. **Connect GitHub.** Create a Railway project from the public repository and choose the production branch. Use a root `Dockerfile` to build React and TypeScript into one production image. Start Express on `0.0.0.0` using Railway’s `PORT` variable. Start with one app replica.
2. **Add PostgreSQL.** Add Railway’s PostgreSQL service in the same project environment with its persistent volume. Reference the database service’s private `DATABASE_URL` in the app service variables, for example `${{Postgres.DATABASE_URL}}` if the database service is named `Postgres`. Keep the database private. Configure a repeatable migration and `demo` seed command as the app’s pre-deploy command. Keep migrations compatible with the currently running release during rollout.
3. **Set runtime variables.** Add the Gemini API key and model and any admin bootstrap values in Railway Variables. In Phase 7 add a private Redis service and reference its connection string as `REDIS_URL`. In Phase 8 add the Web Push VAPID keys and contact subject. Document the variable names in `.env.example` and keep actual values out of Git and the React build.
4. **Configure availability.** Set the HTTP healthcheck to `/api/health`, turn off Serverless sleeping, and use the **Always** restart policy on Hobby. Under Public Networking, use **Generate Domain** for the app service. Use that HTTPS origin for the web UI and API and its `wss://` equivalent for `/ws`.
5. **Scale to two replicas.** Enable the second app replica after Redis fan-out and simulator leader election work. Test with clients connected to separate replicas, restart the current simulator leader, and confirm that another replica resumes the same `demo` match with no duplicate sequences. Keep the app and database in the same Railway region where practical.
6. **Validate the final deployment.** Open the generated domain in incognito, check the health response, sign up and log in, and verify that balls are still being recorded after all browsers disconnect. Confirm WSS reconnect and ordered replay, run the 50-client test, then test Redis fan-out, innings recaps, wicket push, offline scorecard, and voice Q&A. Verify a redeploy preserves data and resumes simulation.
7. **Keep it running through 31 January.** Use Hobby as the hosting plan. It starts at US$5/month with usage above the included amount billed separately. Review current app, PostgreSQL, Redis, volume, and network usage. Set a usage alert that gives you time to act before any configured hard limit can stop services. Schedule PostgreSQL backups and verify there is a recent restorable backup before submission.

[Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles) · [PostgreSQL](https://docs.railway.com/databases/postgresql) · [Pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command) · [Public networking](https://docs.railway.com/networking/public-networking) · [Healthchecks](https://docs.railway.com/deployments/healthchecks) · [Restart policy](https://docs.railway.com/deployments/restart-policy) · [Hobby billing](https://docs.railway.com/pricing/understanding-your-bill) · [Usage alerts](https://docs.railway.com/pricing/cost-control)

## 🔌 Required API contract

Use JSON and preserve the paths, methods, fields and bucket spellings below. Authenticated HTTP requests use `Authorization: Bearer <token>`.

| Method and path | Request and result |
|---|---|
| `GET /api/health` | Returns `{"status":"ok"}`. |
| `POST /api/auth/signup` | Accepts `{email,password,name}` and returns `{token,user}`. |
| `POST /api/auth/login` | Accepts `{email,password}` and returns `{token,user}`. |
| `GET /api/matches` | Lists matches, including `demo`. |
| `GET /api/matches/:id/balls?since=<seq>` | Returns `{"balls":[...]}` with every ball after the given sequence, sorted ascending. |
| `WS /ws?matchId=<id>&since=<seq>` | Every ball message contains `"type":"ball"` and an increasing integer `seq`. Replay missed balls before sending new ones. |
| `POST /api/matches/:id/predictions` | Accepts `{innings,over,bucket}`. Valid buckets are `0-5`, `6-10`, `11+`. |
| `GET /api/matches/:id/leaderboard` | Returns the match rankings and points. |
| `POST /api/matches/:id/chat` | Accepts `{text}`. Blocked abuse returns HTTP `422`. |
| `POST /api/matches/:id/ask` | Accepts `{question}` and returns `{"answer":"..."}`. |
| `POST /api/matches/:id/simulate` | Requires an authenticated admin. |

Added on 27 December, without changing the routes above. All need an authenticated admin, except the scorecard.

| Method and path | Request and result |
|---|---|
| `POST /api/matches/:id/simulate` | Optionally accepts `{outcome}`: `"0"`, `"1"`, `"2"`, `"3"`, `"4"`, `"6"`, `"wide"` or `"wicket"`. Without it, the ball is random. |
| `GET /api/matches/:id/control` | Returns `{"control":{"mode","intervalSeconds"}}`. |
| `PATCH /api/matches/:id/control` | Accepts `mode` (`automatic` or `manual`), `intervalSeconds` (2, 3, 5, 10, 20 or 30), or both. |
| `GET /api/matches/:id/scorecard` | Public. Returns `{"scorecard":{"seq","matchNumber","innings":[...],"playerOfTheMatch"}}` for the current match. |

The WebSocket also sends `heartbeat` and `control` messages, and admins get `403` when they submit a prediction.

## 📊 Data model and event flow

| Record | Fields or constraints that matter |
|---|---|
| Users and sessions | Unique normalized email, password hash, role, token digest and expiry |
| Matches and innings | Stable public match ID, innings ID, current score, legal-ball count and latest sequence |
| Deliveries | Unique `(match_id, seq)`, indexed for replay, with innings, over, participants, runs, extras, legality, wicket and commentary |
| Predictions | Unique `(user_id, match_id, innings_id, over_number)`, bucket, settlement state and points |
| Chat messages and attempts | Match, fan, message timestamp, approved text and recent attempt timestamps for rate limiting |
| Background jobs | Unique job key per delivery or innings, job status, attempts and retry time |

```mermaid
flowchart LR
    S[Ball simulator] --> D[(PostgreSQL)]
    D --> H[WebSocket hub]
    H --> W[Fan browsers]
    W --> A[HTTP API]
    A --> D
    D --> J[AI jobs and grounded stats]
    A --> J
    J --> L[LLM provider]
    J --> D
    J --> H
```

The simulator commits each delivery before the hub publishes it. PostgreSQL provides replay and stats. The AI worker publishes commentary later, linked to the same delivery sequence. Chat moderation runs before chat is committed and broadcast.

## ✅ Task completion tracker

**Status icons:** ✅ done · 🟡 in progress · ⬜ not started or not yet verified

Mark a column ✅ after recording evidence. Use the **Live** column only after checking the public URL. Track all features through all three columns, including both good-to-have features and all three bonuses.

| ID and task | Built | Tested | Live | Evidence to record |
|---|:---:|:---:|:---:|---|
| Railway setup and health | ✅ | ✅ | ✅ | Public URL on 26 Dec: `/api/health` returns 200 on `krikbuzz-live-production-0505c990.up.railway.app`, with PostgreSQL connected and Railway Variables applied |
| Railway availability through 31 January | ⬜ | ⬜ | ⬜ | Sleep off, restart verified, usage alert and recent backup |
| M1 Sign-up, login and admin enforcement | ✅ | ✅ | ✅ | Local contract tests on 26 Dec: sign-up, login, logout, `401`, `403` and admin success all pass. Public URL on 26 Dec: the same sign-up, login, `401`, `403` and admin checks pass. |
| M2 Simulator and accurate score | ✅ | ✅ | ✅ | Local PostgreSQL: two-second cadence, extras, rollover, restart and mobile score updates. Public URL on 26 Dec: ordered automatic balls, matching score snapshots and browser score updates. |
| M3 Live fan-out and ordered replay | ✅ | ✅ | ✅ | Local test on 26 Dec: 50 clients, 385 live messages, 6 ms maximum latency. Five reconnects replayed 15 messages with zero gaps or duplicates. Public WSS on 26 Dec, 50 clients: zero gaps or duplicates in both full runs, but one had a 1,206 ms maximum, over the 1-second limit, and a third run stopped on a 5-second API timeout. A separate 350-message sample had a 198 ms median and 372 ms maximum. After the next deploy the load check passed twice in a row, with 581 ms and 400 ms maximums. With two replicas on 27 Dec: 435 live messages, 414 ms maximum, zero gaps or duplicates. All latencies up to here allow for the test computer’s clock being 0.2 seconds slow. After the admin release on 27 Dec, four runs over an unsteady connection: three had zero gaps or duplicates, with uncorrected maximums of 898, 1,484 and 826 ms, so one was over the limit. The first run also failed, but its details were not kept. Rechecked live that evening with 50 clients: three runs with zero gaps or duplicates and maximums of 1,016, 386 and 1,919 ms, so two were over the limit. In a 27-ball check on 10 connections, the fastest copy of every ball arrived within 0.2 seconds and only single connections were late. |
| M4 Prediction locking and leaderboard | ✅ | ✅ | ✅ | Local tests on 26 Dec: simultaneous duplicates, lock race, wide locks the over, 10/3/0, voided overs and live leaderboard update. Browser check at 390 px passed. Public URL on 26 Dec: a prediction settled, updated connected fans and rejected a repeat. |
| M5 Chat, rate limit and moderation | ✅ | ✅ | ✅ | Local tests on 26 Dec with a fake Gemini server: two-browser chat, `422`, `429` with simultaneous posts, `503` when moderation is down. Public URL on 26 Dec with real Gemini: clean chat posted, abuse got `422` and extra attempts `429`, but some posts got `503` because moderation was unavailable. After commentary was limited to key balls, all 10 posts got the right result with 50 clients connected, and a second browser saw an approved message. |
| M6a Async commentary | ✅ | ✅ | ✅ | Local tests on 26 Dec with a fake Gemini server: outage fallback, retry, and balls not delayed. Public URL on 26 Dec with real Gemini: AI wrote 19 of the 1,179 stored lines and the rest used the factual fallback. After commentary was limited to key balls, every one of 20 balls had a line and 4 of 7 key balls got an AI reaction, within the five-a-minute cap. |
| M6b Grounded Q&A | ✅ | ✅ | ✅ | Local tests on 26 Dec with a fake Gemini server: top scorer, missing data, refusals and injection. Public URL on 26 Dec with real Gemini: correct answers and refusals, but some questions got `503`. After commentary was limited to key balls, all 7 questions were answered or refused correctly in about one second. On the evening of 27 Dec, live questions that need Gemini returned `503` and commentary used facts only. Common questions still worked. The likely cause is the daily Gemini limit, not yet confirmed. |
| M7 Mobile and accessible interface | ✅ | ✅ | ✅ | Local Chrome tests on 26 Dec: axe audit with no violations, keyboard-only flow, retry states, offline catch-up, and no sideways scrolling from 320 to 1280 px. Public URL on 26 Dec, and again with two replicas on 27 Dec: all nine Chrome tests pass. |
| G1 Two Railway replicas with Redis | ✅ | ✅ | ✅ | Local tests on 26 Dec with two server processes and Redis 8.12: shared balls and chat, replay on the other replica, crashed leader replaced, catch-up during a Redis outage. Public URL on 27 Dec with two Railway replicas: both delivered the same sequence, and a fan moved between them with no gaps or duplicates. A redeploy then replaced both replicas during a live match: 51 balls in order, none missed or repeated, and at most 2.1 seconds between balls. A sudden crash was tested locally only. Rechecked live on the evening of 27 Dec: 24 of 25 balls reached both replicas within 32 ms of each other and one took 920 ms, with no gaps. |
| G2 Three-highlight innings summary | ✅ | ✅ | ✅ | Local tests on 26 Dec with a fake Gemini server: one recap per innings, facts match the stored balls, invalid picks rejected. Public URL on 26 Dec with real Gemini: an AI-picked recap with three highlights appeared once at the innings close. |
| Admin match controls (extra) | ✅ | ✅ | ✅ | Local tests on 27 Dec with two server processes and Redis: `401`, `403` and `400` cases, no automatic balls in manual mode, chosen results reach both replicas, no wicket on a free hit, 3-second pace, return to automatic after 10 idle minutes, and admin predictions refused. Chrome test: a fan stays live through 12 quiet seconds and sees the admin’s six, and the admin screens pass the axe audit from 320 to 1280 px. The migration was applied while the previous release kept bowling. Public URL on 27 Dec, signed in as the admin in normal Chrome: no balls for 12 seconds in manual mode with the status still live, a chosen six appeared as the next ball, and automatic bowling resumed at 2 seconds. A bug check later that day fixed three faults: a failed ball left the old result showing, a signed-out fan’s chat draft and questions stayed for the next person, and scores of 100 or more were too wide for phones. Each has a Chrome test, and all 12 pass locally. |
| Match ending and break (extra) | ✅ | ✅ | ✅ | Local tests on 27 Dec with two server processes and Redis: a finished match stays stopped with nobody watching, restarts for an HTTP visit or a fan on the other replica, waits in manual mode, and starts early for an admin, with no gap in `seq`. The default break measured 60.0 seconds. Chrome tests: both kinds of win and a tie, the countdown, the axe audit, and one ball bowled by **Start match now**. Public URL on 27 Dec with two replicas: a real match ended, the winner and countdown appeared at phone and desktop sizes, and the next match started after 60.0 seconds with no gap. **Start match now** then worked on the public URL, with the next ball following in order. The wait with nobody watching was checked locally only. |
| Full scorecard (extra) | ✅ | ✅ | ✅ | Local tests on 27 Dec: exact figures for a known set of balls, batting plus extras and bowling both equal the score over 300 random matches, and the API matches the stored balls. Chrome tests: updates with the board, axe audit, no cut-off tables from 320 to 1280 px, retry after an error, and opens offline. Public URL on 27 Dec: the API matches the stored balls, and the scorecard kept up with the board, fitted every width and opened offline. |
| Match moments, run chart, player of the match, prediction message and link preview (extra) | ✅ | ✅ | ✅ | Local tests on 27 Dec: moments never cover the score and skip balls loaded on opening, chart totals equal the score over 300 random matches, the player is picked by points, and only waiting predictions are announced. Axe audit passed and nothing scrolls sideways from 320 to 1280 px. Public URL on 27 Dec: moments, the run chart and the preview picture passed their Chrome tests, and a real match ended with the player of the match shown. The prediction message was checked locally only. |
| Usability fixes (extra) | ✅ | ✅ | ⬜ | Local Chrome tests on 27 Dec: a guest’s pick survives sign-up or is offered for the next over, fans stay signed in across tabs while admins don’t, inputs clear the tabs on sideways phones, a quiet match says it is waiting, an empty scoreboard shows before the script loads, sign-up names one problem at a time, unknown addresses open the match, and the bowl button stays still. Checked live on 27 Dec: the waiting message, empty scoreboard, unknown addresses, sign-up message, admin login staying in its own tab, and the still bowl button. Still to check live: the steps that need a fan account, and the Chat input on a sideways phone. |
| Bonus wicket push | ✅ | ✅ | ✅ | Local tests on 26 Dec: one send per subscriber and wicket, retry, expired subscriptions removed, and notification shown from a simulated push. Google refused to register the automated browser, so real delivery was checked by hand. Normal Chrome on 27 Dec: a push sent by the app’s own sender with test keys was accepted by Google (201) and shown in 0.6 seconds. On the public URL, alerts first failed because the VAPID private key in Railway was the wrong length. After a new key pair was deployed, an alert for ball 35401 appeared 0.9 seconds after the wicket with the match page closed, and its details matched the stored ball. |
| Bonus offline scorecard | ✅ | ✅ | ✅ | Local Chrome tests on 26 Dec: opens offline and with the server stopped, shows the saved time, then catches up in order. Public URL on 26 Dec: opens offline and catches up when back online. |
| Bonus voice Q&A | ✅ | ✅ | ✅ | Local tests on 26 Dec with simulated speech: transcript review, blocked microphone and unsupported browser. Public URL on 27 Dec in normal Chrome: a question played through the computer’s speakers was picked up by the real microphone, reviewed and sent. It named the same top scorer as the typed question, and both totals matched the stored balls. |

### 📅 Suggested work order in IST

- **26 December** — Set up the repo and deployment shell. Build auth, simulator, scoreboard, then ordered replay. Get a working demo URL early.
- **27 December, morning** — Add predictions, leaderboard, chat, moderation, commentary and grounded Q&A.
- **27 December, afternoon** — Verify the mandatory flows, then deploy Redis and test both replicas, the AI recap, wicket push, offline scorecard, and voice Q&A. Finish the docs and rehearse the walkthrough.
- **27 December, evening** — Recheck both submission links in incognito, then submit before 11:59 PM IST.

## 🏆 Evaluation and submission checklist

The project rubric assigns 10 points for auth and roles, 12 for live feed and data model, 20 for realtime, 15 for predictions and leaderboard, 10 for chat, 18 for AI, and 15 for engineering. The brief lists up to 30 bonus points. Mandatory requirements score only if they work on the live link.

- [x] Public GitHub repository created after 21 December 2026 at 12:00 AM IST.
- [ ] No secrets in repository files or Git history. Production credentials configured on the host.
- [x] `README.md` has setup, `.env.example` instructions, test login details, feature status, and an honest AI usage log. Include the test commands.
- [x] `ARCHITECTURE.md` has the system diagram, data model and trade-offs. Document exact API routes and any specified tool names.
- [ ] Railway Hobby, PostgreSQL storage and backup, Redis, and usage alerts are configured for the final deployment.
- [ ] Both good-to-have features and all three bonuses pass their live checks.
- [ ] Public link opens in incognito and the `demo` match updates without manual intervention. Hosting is configured to stay up through 31 January 2027.
- [ ] Record live contract and 50-client test results. Verify fan and admin authorization on the production API.
- [ ] Write three lines, up to 600 characters total, covering what shipped, how it works and what you’d add next. Match the wording to verified features.
- [ ] Review the solo-build attestation and rehearse the 20-minute walkthrough. Submit only once the links are final, because they lock on submission.
- [ ] Confirm the portal shows the project as submitted before the deadline.

### 🎤 Walkthrough rehearsal

1. **How does a reconnecting fan catch up?** Show where the browser stores `lastSeq`, how the server tracks new deliveries during replay, and what prevents gaps or duplicate application.
2. **How do you stop the AI from inventing stats?** Show the stored query behind a top-scorer answer, the validated inputs for commentary, and a question the API declines because the data can’t answer it.
3. **What breaks first at 100,000 fans?** Explain how one server’s socket count, outbound bandwidth and replay bursts become limits. Describe what you would measure first and how multiple hubs, bounded buffers and durable replay would help.
