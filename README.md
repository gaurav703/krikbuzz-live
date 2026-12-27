# Krikbuzz Live

Krikbuzz Live is a cricket match centre that works on phones and computers. Fans watch a live demo match ball by ball, guess the runs in the next over, chat, and ask questions about the match.

- **Live app:** [krikbuzz-live-production-0505c990.up.railway.app](https://krikbuzz-live-production-0505c990.up.railway.app)
- **How to use the app:** [user.md](user.md)
- **How it works inside:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Plan, API details and test results:** [PROJECT_PLAN.md](PROJECT_PLAN.md)

It is built with React, Node.js, Express, WebSockets, PostgreSQL, Redis and Gemini, and runs on Railway.

## Run it on your computer

You need Node.js 24 (24.9 or newer) and PostgreSQL.

1. Start PostgreSQL. If you don’t have it, Docker can run it:

   ```sh
   docker run --name krikbuzz-postgres -d -p 127.0.0.1:5432:5432 \
     -e POSTGRES_USER=krikbuzz -e POSTGRES_PASSWORD=local-only-password \
     -e POSTGRES_DB=krikbuzz -v krikbuzz-pgdata:/var/lib/postgresql/data postgres:17
   ```

2. Set up and start the app:

   ```sh
   cp .env.example .env
   npm ci
   npm run build
   npm run db:migrate
   npm start
   ```

3. Open `http://localhost:3000`.

To see code changes as you work, run `npm run dev:api` and `npm run dev:web` in two terminals.

## Settings

Put these in `.env` on your computer, or in Railway Variables for the live app. Never put real passwords or keys in Git.

| Setting | What it does | Needed? |
|---|---|---|
| `DATABASE_URL` | Connects to PostgreSQL | Yes |
| `PORT` | The app’s port. The default is 3000. | No |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Create the admin account | For admin |
| `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD` | Create a demo fan account | No |
| `GEMINI_API_KEY` | Turns on chat and AI features | For chat and AI |
| `GEMINI_MODEL` | The Gemini model. The default is `gemini-3.5-flash-lite`. | No |
| `REDIS_URL` | Shares live updates between copies of the app | For two or more copies |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Turn on wicket alerts | For alerts |
| `MATCH_BREAK_SECONDS` | The break between matches. The default is 60. | No |

- **No Gemini key?** The match still runs with simple commentary, and common questions still work. Chat posts are refused because they can’t be checked for abuse.
- **Alert keys:** create them with `npx web-push generate-vapid-keys`. Don’t change them later, or existing alerts will stop. `VAPID_SUBJECT` is a contact address, such as `mailto:you@example.com`.

## Test logins

- **Fan:** choose **Create account** in the app. Any test email works, with a password of at least 12 characters.
- **Admin:** set `ADMIN_EMAIL` and `ADMIN_PASSWORD`, then run `npm run db:migrate`. Use an email that has never signed up as a fan.

Running `npm run db:migrate` again doesn’t change the password of an existing account.

## What you can do

- **Watch.** A new ball comes about every two seconds. Each team bats for five overs. After a match, the winner shows for one minute and then the next match starts. If nobody is watching, the next match waits.
- **See the details.** Open the full scorecard or the run chart. The player of the match has the most points: one per run and 20 per wicket.
- **Predict.** Guess `0-5`, `6-10` or `11+` runs before an over starts. The right range earns 10 points, the range next to it earns 3, and any other earns 0.
- **Chat.** Abusive messages are blocked. Each fan can try five times in 10 seconds.
- **Ask.** Ask about the match by typing or speaking. Answers come from saved match data.
- **Get alerts.** Your browser can tell you when a wicket falls, even with the page closed.
- **Go offline.** The last score you saw still opens.
- **Run the match as an admin.** Let it bowl by itself, or bowl each ball and choose the result. This changes the match for everyone.

## Run the tests

Tests create accounts, so use a database you don’t mind filling with test data. Build and start the app first, except for the unit tests.

| Command | What it checks |
|---|---|
| `npm run typecheck` | Types in the server and web code |
| `npm run test:unit` | Cricket rules, scoring and replay. The app doesn’t need to be running. |
| `npm test` | Unit tests and the API |
| `npm run test:e2e` | The app in Chrome, including keyboard use and accessibility |
| `npm run test:load` | 50 live connections, with lost connections and catch-up |
| `npm run test:replicas` | Two copies of the app sharing one match |

Some API tests need settings from `.env` and skip without them. To load the settings, run:

```sh
node --env-file-if-exists=.env --test tests/contract/*.test.mjs
```

- To test another address, set `TEST_BASE_URL`. On the live app, tests that sign up leave real accounts behind.
- Set the match to **Automatic** and **2 sec** before the live and load tests. The admin browser tests pause the match while they run.
- `npm run test:e2e` uses your installed Chrome. Set `BROWSER_PATH` to use another Chromium browser.
- To try the AI features without a key, run `PORT=4010 node tests/support/fake-gemini.mjs`. Then start the app with `GEMINI_API_KEY=fake GEMINI_API_URL=http://127.0.0.1:4010`.

## Put it on Railway

1. Connect the GitHub repository to a Railway app service.
2. Add PostgreSQL and Redis as private services.
3. Add the settings above to the app’s variables.
4. Turn off app sleeping, create a public domain, and use two replicas.

Railway builds the app from `Dockerfile`. `railway.toml` updates the database before each release and checks `/api/health`. If the address changes, update the link preview in `web/index.html`.

## Feature status

Everything below is built and tested locally. “Live” means it was also checked on the public app.

| Feature | Live check |
|---|---|
| Sign-up, login, logout and admin-only access | ✅ Live |
| Automatic match, scoreboard and ball history | ✅ Live |
| Live updates and catch-up after a lost connection, with 50 connections | ✅ Live. A few runs on a slow connection went over one second. |
| Predictions, points and leaderboard | ✅ Live |
| Fan chat with abuse checks and a posting limit | ✅ Live with real Gemini |
| AI commentary, innings recap and Ask the match | ✅ Live with real Gemini |
| Two copies of the app with Redis | ✅ Live. A sudden crash was tested locally only. |
| Wicket alerts, offline score and voice questions | ✅ Live |
| Admin controls: automatic, manual, speed and chosen results | ✅ Live |
| Winner screen, one-minute break and **Start match now** | ✅ Live. The wait when nobody is watching was tested locally only. |
| Full scorecard | ✅ Live |
| Big moments, run chart, player of the match and link preview | ✅ Live |
| Message showing how your prediction scored | Tested locally only |
| Easier sign-up, waiting messages and small-screen fixes | Partly live. Keeping a guest’s pick, staying signed in, and chat on a sideways phone were tested locally only. |

[PROJECT_PLAN.md](PROJECT_PLAN.md#-task-completion-tracker) has the test results behind each row.

## AI usage log

**Codex** helped with:

- the project plan and the first user guide
- the project setup, login and database (Phase 1)
- the match simulator and scoreboard (Phase 2)
- live updates and catch-up (Phase 3)

**Claude Code** helped with:

- predictions and the leaderboard (Phase 4)
- chat, commentary and Ask the match (Phase 5)
- accessibility, error messages and browser tests (Phase 6)
- Redis, two replicas and innings recaps (Phase 7)
- alerts, offline use and voice questions (Phase 8)
- the current design, admin controls, match ending, scorecard, run chart and other extras
- a review as a guest, fan and admin, with ten fixes
- testing the live app and writing these documents

**Gemini** runs inside the app. It checks chat for abuse, picks three highlights for each recap, writes a short reaction to wickets, fours and sixes, and works out which saved stat a question is about.
