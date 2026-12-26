# Krikbuzz Live architecture

## Phase 2 runtime

```mermaid
flowchart LR
    B[Fan browser] -->|HTTPS| A[Express app and built React frontend]
    A -->|Private connection| P[(PostgreSQL)]
    M[Pre-deploy migration command] --> P
    T[Simulator in the Node.js process] --> P
```

The public app serves React and the HTTP API from one origin. PostgreSQL stores accounts and sessions and is reachable over Railway’s private network. The database migration command applies each numbered SQL file once and seeds the `demo` match. It can also provision a dedicated admin account when the environment supplies both admin values.

## Data model

- `users` stores a normalized unique email, display name, Argon2id password hash, and role. Sign-up always creates a fan.
- `sessions` stores a SHA-256 digest of a random Bearer token and an expiry. The API reads the user’s current role on the server. Signing out removes that session.
- `matches` stores the latest sequence and last delivery time. `innings` stores runs, wickets, legal balls, batter positions and free-hit state. `deliveries` stores each outcome with its score snapshot. `(match_id, seq)` uniquely identifies a delivery over the lifetime of the demo.
- `predictions` reserves one entry per user, match, innings, and over. `chat_messages` persists approved messages. `jobs` supports later background commentary, recap, and notification delivery.

## How a delivery becomes a score

1. The simulator takes a PostgreSQL row lock on `demo`. Automatic ticks check the last delivery time. Admin requests use the same lock to ensure simultaneous requests cannot allocate the same sequence.
2. The rules engine calculates the outcome and next innings state. Wides and no-balls add to the score without adding a legal ball. Strike and chase state carry over from the stored innings.
3. One transaction saves the delivery and its score snapshot, updates the innings, and advances the match sequence. On restart the simulator resumes from those rows. The browser polls `/api/matches/demo/balls?since=<seq>` and appends the ordered deliveries it missed.

## Trade-offs and later phases

- One app instance keeps the initial deployment simple. When we add a second replica, Redis will broadcast committed events and PostgreSQL will remain the source for ordered replay and simulation coordination.
- The web app keeps its Bearer session in browser session storage for tab reloads. Keep scripts and dependencies tightly controlled so they cannot read user sessions through injected JavaScript.
- The automatic simulator and admin simulation endpoint run now. WebSocket fan-out, Redis, and AI jobs are planned for later phases. See [the project plan](PROJECT_PLAN.md) for that event flow and the exact API contract.
