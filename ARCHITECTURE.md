# Krikbuzz Live architecture

## Current runtime

```mermaid
flowchart LR
    B[Fan browser] -->|HTTPS| A[Express app and built React frontend]
    A -->|Private connection| P[(PostgreSQL)]
    M[Pre-deploy migration command] --> P
    T[Simulator in the Node.js process] --> P
    T -->|After commit| H[WebSocket hub]
    H -->|Replay query| P
    H <-->|Events between replicas| R[(Redis)]
    H -->|WSS| B
```

The public app serves React and the HTTP API from one origin. PostgreSQL stores accounts and sessions and is reachable over Railway’s private network. The database migration command applies each numbered SQL file once and seeds the `demo` match. It can also provision a dedicated admin account when the environment supplies both admin values.

## Data model

- `users` stores a normalized unique email, display name, Argon2id password hash, and role. Sign-up always creates a fan.
- `sessions` stores a SHA-256 digest of a random Bearer token and an expiry. The API reads the user’s current role on the server. Signing out removes that session.
- `matches` stores the latest sequence, last delivery time, bowling mode and seconds between balls. `innings` stores runs, wickets, legal balls, batter positions and free-hit state. `deliveries` stores each outcome with its score snapshot. `(match_id, seq)` uniquely identifies a delivery over the lifetime of the demo.
- `predictions` allows one entry per user, match, innings, and over. An entry is pending, scored, or voided. `chat_messages` persists approved messages. `chat_attempts` holds recent post times for the rate limit. `jobs` holds commentary, recap and wicket alert jobs until they finish. `push_subscriptions` stores each browser’s push address and encryption keys. `innings_recaps` stores three highlights per completed innings.

## How a delivery becomes a score

1. The simulator takes a PostgreSQL row lock on `demo`. Automatic ticks check the last delivery time. Admin requests use the same lock to ensure simultaneous requests cannot allocate the same sequence.
2. The rules engine calculates the outcome and next innings state. Wides and no-balls add to the score without adding a legal ball. Strike and chase state carry over from the stored innings.
3. One transaction saves the delivery and its score snapshot, updates the innings, and advances the match sequence. On restart the simulator resumes from those rows. Both automatic ticks and admin requests publish their ball through the hub after the transaction commits.
4. An admin can switch the match between automatic and manual, choose 2, 3, 5, 10, 20 or 30 seconds between balls, and choose a ball’s result. The settings live on the `matches` row, so they apply on every replica and survive a restart. The simulator rereads them under the row lock at least once a second. After 10 minutes without a ball, a manual match goes back to automatic. Admins can’t make predictions, because they can choose the result.
5. A match is over when an even-numbered innings is completed. The simulator then waits one minute from the last ball, and longer if nobody is watching. An open socket or a read of the match list or ball history on any replica counts as watching. Replicas share this through Redis, and if Redis is down the simulator assumes someone is there. An admin can skip the break by bowling the first ball. The state is derived from stored rows, so a restart during the break needs no recovery.

## WebSocket delivery and replay

1. The browser opens `/ws?matchId=demo&since=120` after applying delivery 120. It keeps the last 18 balls and their score snapshots in local storage for reloads and offline use. New tabs load recent history through HTTP.
2. The hub registers the socket in the match room before reading the latest sequence. If the latest sequence is 125, it reads deliveries 121 through 125 from PostgreSQL in order. Each JSON message carries `type: "ball"` and an integer `seq`.
3. While that query is running, a commit for 126 advances the target sequence. The hub keeps reading ordered pages of up to 128 deliveries until the socket catches up. Only the cursor and highest known sequence need to be tracked for each replay. A late notification for a sequence already sent is ignored.
4. Live sockets receive each new ball directly. A gap in server notifications triggers another history read. The hub pings clients every 15 seconds and drops stalled sockets or connections that exceed the 512 KiB output buffer limit.
5. The browser ignores repeats, uses the HTTP history endpoint to repair unexpected gaps, and retries closed or silent sockets with exponential backoff and jitter. When no ball has arrived for three seconds, the server checks PostgreSQL each second and sends `{"type":"heartbeat","latestSeq":n}`, so a slow or manual match isn’t mistaken for a lost connection. After a match, the heartbeat also carries `nextMatchIn`: the seconds left, or `null` in manual mode. The server sends the remaining time, so the countdown doesn’t depend on the fan’s clock. If PostgreSQL is down the heartbeats stop, and the browser shows that it is reconnecting. The last score stays visible while reconnecting.

## Web interface

The app is one page. The address hash picks the screen (`#match`, `#predict`, `#chat`, `#ask`, `#admin`, `#login`, `#signup`, `#account`, `#alerts`), so links, reloads and the Back button work without a router. Admins get `#admin` in place of `#predict`. Below 1024 px each screen fills the page, with tabs at the bottom and the score at the top. On wider screens the match stays visible and the other screens open in a side panel. The match, chat, questions and alerts stay mounted when hidden, so changing tabs keeps drafts, answers and subscriptions. An empty scoreboard in `index.html` shows until the script loads. An unknown page address redirects to `/`. Fonts come from Google Fonts and load without blocking the page. System fonts are used until then, and offline.

**Scorecard.** `GET /api/matches/:id/scorecard` builds both innings of the current match from the stored balls in `server/src/cricket/scorecard.ts`. Nothing extra is stored, so it can’t disagree with the score. The browser reloads it after each ball only while the scorecard is open, or once a match is over to complete the winner screen. It keeps the last copy in local storage for offline use. The run chart and player of the match come from the same response. Player points are one per run and 20 per wicket, calculated in code.

## Predictions and leaderboard

1. A submission takes a shared lock on the match row, then reads the latest delivery to check that the over hasn’t started. The simulator takes an exclusive lock on the same row, so an over cannot begin while a prediction is being accepted. Fans don’t block each other. The primary key rejects duplicates.
2. The transaction that saves the last ball of an over also scores its predictions. Only pending rows change, so repeating settlement can’t award points twice. If the innings ends early, the same transaction voids predictions for overs that were never bowled.
3. After the commit, the hub sends the ball and then a `leaderboard` message with the top 20. These messages have no `seq` and aren’t replayed. The browser reloads the leaderboard over HTTP when it reconnects.

`POST /api/matches/:id/predictions` returns `201`, or `409` with a `code` of `locked` or `duplicate`. `GET` on the same path returns the signed-in fan’s ten latest predictions. `GET /api/matches/:id/leaderboard` is public.

## Chat and grounded AI

The Gemini adapter in `server/src/ai/gemini.ts` requests JSON that matches a schema. It applies a timeout and reports each failure as blocked, rate-limited, or unavailable.

- **Chat.** A post passes the session check, validation, the rate limit, and moderation before it is saved and broadcast. A per-fan PostgreSQL lock keeps the limit correct for simultaneous posts. A short word list blocks obvious abuse and Gemini reviews the rest. A failed check is retried once after a second. If there is still no verdict, the API returns `503` and publishes nothing.
- **Commentary.** The delivery transaction adds a job, and a separate worker processes it, so Gemini can’t delay a ball. The server writes the facts, such as bowler, batter and result. Gemini adds one reaction sentence, which is dropped if it contains numbers, names, shots or outcomes. Only wickets, fours and sixes ask Gemini, at most five times a minute per replica, so chat and questions keep most of the request limit. Other balls use the factual line. After one retry the factual line is used alone. A rate limit pauses commentary calls for a minute. Updates go out as `{"type":"commentary","ballSeq":120,...}`.
- **Innings recap.** The delivery that ends an innings adds one recap job. The server writes up to six facts from the stored balls and Gemini picks three by id. If the pick is invalid or unavailable, the first three are used. The primary key allows one recap per innings. `GET /api/matches/:id/recap` returns the latest.
- **Ask the match.** Common questions such as the score are matched in code. For the rest, Gemini receives only the question and chooses a topic, scope and player from fixed lists. `server/src/cricket/stats.ts` computes the answer from the current match’s stored balls. An injected instruction can at most select a different lookup. Other questions get a refusal.

`GET /api/matches/:id/chat` returns the 50 latest messages. Chat and commentary messages have no `seq` and aren’t replayed, so the browser reloads them over HTTP after a reconnect.

## Alerts, offline use and voice

- **Wicket alerts.** The delivery transaction adds one job per wicket. A separate queue turns it into one job per subscription, keyed by wicket and subscription, so each send is queued once. Temporary failures are tried up to three times and alerts older than a minute are dropped. Subscriptions that the push service reports as gone are deleted. The API accepts only addresses at known push services, because the server later sends requests to them.
- **Offline scorecard.** The service worker stores the page and its assets, and tries the network first for page loads. It never caches `/api`. The page keeps the latest 18 balls and the time in local storage. After ten minutes away it reloads the recent score instead of replaying every missed ball.
- **Voice.** Speech recognition fills the existing question field. The fan reviews the text and sends it, so spoken and typed questions follow the same path.

## Running more than one replica

1. **One simulator.** Each replica tries to take a PostgreSQL advisory lock on its own dedicated connection. The holder bowls. If it stops or crashes, PostgreSQL releases the lock and another replica takes over, usually within a second or two. During a handover, the match row lock and the two-second check still prevent duplicate deliveries.
2. **Fan-out.** A replica sends each event to its own sockets, then publishes it to Redis for the others. Replicas ignore their own events when they come back.
3. **Missed events.** Redis Pub/Sub doesn’t store messages. If a watched match is quiet for three seconds, the replica checks PostgreSQL and replays anything missing. Balls therefore keep arriving during a Redis outage, a few seconds late and in order. Chat and leaderboard updates sent during an outage appear on other replicas after a reload.
4. **Shared jobs.** Replicas claim jobs with `SKIP LOCKED`, so each job runs once at a time. They tell each other which matches have fans, so any of them knows when to use Gemini.

The WebSocket handshake returns an `X-Replica` header, which `npm run test:replicas` uses to confirm that it reached two replicas.

## Trade-offs and later phases

- The question limit is counted in memory by each process, so two replicas allow twice as many.
- Commentary calls stop when nobody is watching. One call every two seconds would otherwise be about 43,000 a day. While fans watch, only key balls get an AI reaction, because a call per ball could use up the request limit that chat checks need.

- The leaderboard is calculated from all predictions for the match after each settled over. If that becomes slow, store running totals per fan.

- A fan’s Bearer session is kept in local storage, so it survives closing the tab and lasts up to seven days. On a shared computer a fan needs to sign out. An admin’s session stays in session storage and ends with the tab. Keep scripts and dependencies tightly controlled so they cannot read user sessions through injected JavaScript.
- The automatic simulator and admin simulation endpoint run now. See [the project plan](PROJECT_PLAN.md) for that event flow and the exact API contract.
