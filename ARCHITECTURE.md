# Krikbuzz Live architecture

## Phase 1 runtime

```mermaid
flowchart LR
    B[Fan browser] -->|HTTPS| A[Express app and built React frontend]
    A -->|Private connection| P[(PostgreSQL)]
    M[Pre-deploy migration command] --> P
```

The public app serves React and the HTTP API from one origin. PostgreSQL stores accounts and sessions and is reachable over Railway’s private network. The database migration command applies each numbered SQL file once and seeds the `demo` match. It can also provision a dedicated admin account when the environment supplies both admin values.

## Data model

- `users` stores a normalized unique email, display name, Argon2id password hash, and role. Sign-up always creates a fan.
- `sessions` stores a SHA-256 digest of a random Bearer token and an expiry. The API reads the user’s current role on the server. Signing out removes that session.
- `matches`, `innings`, and `deliveries` reserve the score and replay model. `(match_id, seq)` uniquely identifies a delivery over the lifetime of the demo.
- `predictions` reserves one entry per user, match, innings, and over. `chat_messages` persists approved messages. `jobs` supports later background commentary, recap, and notification delivery.

## Trade-offs and later phases

- One app instance keeps the initial deployment simple. When we add a second replica, Redis will broadcast committed events and PostgreSQL will remain the source for ordered replay and simulation coordination.
- The web app keeps its Bearer session in browser session storage for tab reloads. Keep scripts and dependencies tightly controlled so they cannot read user sessions through injected JavaScript.
- The simulation endpoint enforces auth now. The simulator, WebSocket hub, Redis, and AI jobs will run once their phases are built. See [the project plan](PROJECT_PLAN.md) for that event flow and the exact API contract.
