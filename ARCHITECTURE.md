# How Krikbuzz Live works

## The big picture

One Node.js app does three jobs: it serves the web page, answers API requests, and sends live updates. PostgreSQL saves everything. Redis passes live updates between copies of the app.

```mermaid
flowchart LR
    B[Fan browser] -->|Page and API requests| A[Node.js app]
    A -->|Live updates| B
    A -->|Save and read| P[(PostgreSQL)]
    A <-->|Share updates between copies| R[(Redis)]
    A -->|Chat checks, commentary, questions| G[Gemini]
    A -->|Wicket alerts| N[Browser push service]
```

The live app runs two copies, called replicas. If one stops, the other keeps going.

## What we save

| Table | What it holds |
|---|---|
| `users` | Name, email, protected password (Argon2id) and role. Sign-up always creates a fan. |
| `sessions` | Who is signed in. Only a SHA-256 digest of the login token is saved, never the token. |
| `matches` | The latest ball number, bowling mode and speed |
| `innings` | Runs, wickets, balls and who is batting |
| `deliveries` | Every ball, with the score after it |
| `predictions` | One guess per fan per over |
| `chat_messages`, `chat_attempts` | Approved messages, and recent attempts for the posting limit |
| `jobs` | Commentary, recap and alert work waiting to be done |
| `innings_recaps` | Three highlights for each finished innings |
| `push_subscriptions` | Browsers that asked for wicket alerts |

Each ball has a number called `seq`. It goes up by one every ball and never resets, even in a new match. This is how the app knows if a ball is missing.

## What happens when a ball is bowled

1. The app locks the match row in PostgreSQL, so two balls can’t be bowled at once.
2. It works out the result and the new score. Wides and no-balls add runs but don’t count as one of the six balls.
3. It saves the ball and the score together in one transaction. Either both are saved or neither is.
4. Only then does it send the ball to fans, so fans never see a ball that wasn’t saved.

Automatic balls and admin balls use the same steps. After a restart, the match continues from the saved score.

**Between matches.** The winner shows for one minute. The next match then starts if someone is watching. If nobody is, it waits. An admin can skip the break.

**Admin controls.** The mode and speed are saved in the database, so every replica uses them. A manual match goes back to automatic after 10 minutes without a ball. Admins can’t predict, because they can choose the result.

## How a fan catches up after losing connection

1. The browser remembers the last ball it showed, for example 120.
2. It reconnects with `/ws?matchId=demo&since=120`.
3. The server reads the balls after 120 from PostgreSQL and sends them in order.
4. If new balls are bowled during this, the server sends those next, also in order. The fan then gets live balls again.

The browser ignores a ball it already has. If it sees a gap, it asks the API for the missing balls.

**Quiet matches.** If no ball comes for three seconds, the server sends a small “still here” message called a heartbeat, about once a second. The app then knows that the match is waiting and the connection is fine. After a match, the heartbeat also carries the countdown.

**Slow connections.** The server drops a connection that stops answering or falls too far behind. The browser then reconnects and catches up.

## Predictions

- A guess is accepted only before the first ball of the over. Saving a guess and bowling a ball both lock the match row, so a late guess can’t slip in.
- The last ball of an over also gives out the points, in the same transaction. Points can’t be given twice.
- If an innings ends during an over, the runs so far count. If an over is never bowled, its guesses are cancelled.
- The new leaderboard is sent to everyone after the points are saved.

## How AI is used

AI never holds up a ball, and it never makes up the numbers. Our code works out every score and stat.

- **Chat.** A message is checked before anyone sees it. A short word list catches clear abuse, then Gemini checks the rest. If Gemini can’t answer, the message isn’t posted.
- **Commentary.** The app writes the facts, such as the bowler, batter and result. For wickets, fours and sixes, Gemini adds one short reaction. The app drops a reaction that contains numbers, names, shots or results. If Gemini fails, fans still see the facts.
- **Recap.** The app writes up to six facts about the innings and Gemini picks three.
- **Ask the match.** Gemini only works out what the question is about. Our code finds the answer in the saved balls. If the data can’t answer it, the app says so. A trick question can’t make it invent a stat.

Gemini has a request limit, so each replica asks for at most five reactions a minute, and only when someone is watching.

## Running two replicas

- **One bowler.** PostgreSQL gives a lock to one replica, and only that one bowls automatically. If it stops, the other usually takes over within a second or two.
- **Shared updates.** A replica sends each update to its own fans, then to the other replica through Redis.
- **If Redis fails.** Each replica checks PostgreSQL for missing balls, so fans still get every ball in order, a few seconds late. New chat messages may need a page reload.
- **Shared work.** The replicas share the `jobs` table. Each job is taken by one replica at a time.

## The web page

- It is one page with tabs for the match, predictions, chat and questions. On a phone, the tabs are at the bottom. On a computer, the match stays on the left.
- The scorecard, run chart and player of the match are worked out from the saved balls each time, so they always match the score.
- The last 18 balls are kept in the browser, so the score opens offline.
- Voice only fills in the question box. The fan checks the text before sending it.
- A wicket alert is sent once to each browser. Alerts older than a minute are dropped.

## API

Send `Authorization: Bearer <token>` when a login is needed.

| Request | Who | What it does |
|---|---|---|
| `GET /api/health` | Anyone | Checks that the app is working |
| `POST /api/auth/signup` | Anyone | Creates a fan account |
| `POST /api/auth/login` | Anyone | Logs in |
| `POST /api/auth/logout` | Signed in | Logs out |
| `GET /api/matches` | Anyone | Lists matches |
| `GET /api/matches/:id/balls?since=<seq>` | Anyone | Balls after a ball number |
| `GET /api/matches/:id/scorecard` | Anyone | Full scorecard |
| `GET /api/matches/:id/recap` | Anyone | Latest innings recap |
| `GET /api/matches/:id/leaderboard` | Anyone | Points table |
| `GET /api/matches/:id/predictions` | Signed in | Your latest predictions |
| `POST /api/matches/:id/predictions` | Fan | Makes a prediction |
| `GET /api/matches/:id/chat` | Anyone | Latest 50 messages |
| `POST /api/matches/:id/chat` | Signed in | Posts a message |
| `POST /api/matches/:id/ask` | Anyone | Asks a question |
| `GET /api/push/key` | Anyone | Public key for wicket alerts |
| `POST /api/matches/:id/push-subscriptions` | Anyone | Turns on wicket alerts |
| `DELETE /api/matches/:id/push-subscriptions` | Anyone | Turns off wicket alerts |
| `GET /api/matches/:id/control` | Admin | Shows the mode and speed |
| `PATCH /api/matches/:id/control` | Admin | Changes the mode or speed |
| `POST /api/matches/:id/simulate` | Admin | Bowls a ball |
| `WS /ws?matchId=<id>&since=<seq>` | Anyone | Live updates |

[PROJECT_PLAN.md](PROJECT_PLAN.md#-required-api-contract) has the exact fields.

## Choices and limits

- **Staying signed in.** A fan stays signed in for up to seven days in the same browser, so they should sign out on a shared computer. An admin is signed out when the tab closes, because an admin can change the match. Both tokens are kept in the browser, so a harmful script on the page could read them.
- **Question limit.** Each replica counts questions itself: 20 a minute from one address. Two replicas can allow twice that.
- **Leaderboard.** Points are added up again after each over that had predictions. With a lot of fans, saving a running total would be faster.
- **Many more fans.** We tested 50 live connections. With many thousands, sending every ball to everyone would probably be the first limit, along with many fans catching up at once. The next step would be more replicas and a larger load test.
