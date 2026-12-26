CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email = lower(email)),
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE matches (
  id text PRIMARY KEY,
  name text NOT NULL,
  latest_seq integer NOT NULL DEFAULT 0 CHECK (latest_seq >= 0)
);
INSERT INTO matches (id, name) VALUES ('demo', 'Demo match');

CREATE TABLE innings (
  match_id text REFERENCES matches (id),
  number integer CHECK (number > 0),
  runs integer NOT NULL DEFAULT 0 CHECK (runs >= 0),
  wickets integer NOT NULL DEFAULT 0 CHECK (wickets BETWEEN 0 AND 10),
  legal_balls integer NOT NULL DEFAULT 0 CHECK (legal_balls >= 0),
  PRIMARY KEY (match_id, number)
);

CREATE TABLE deliveries (
  match_id text NOT NULL,
  seq integer CHECK (seq > 0),
  innings integer NOT NULL,
  over_number integer NOT NULL CHECK (over_number > 0),
  batter text NOT NULL,
  bowler text NOT NULL,
  bat_runs integer NOT NULL CHECK (bat_runs >= 0),
  extras integer NOT NULL CHECK (extras >= 0),
  legal boolean NOT NULL,
  wicket boolean NOT NULL,
  commentary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, innings) REFERENCES innings (match_id, number)
);

CREATE TABLE predictions (
  user_id uuid REFERENCES users (id),
  match_id text,
  innings integer,
  over_number integer CHECK (over_number > 0),
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points integer CHECK (points IN (0, 3, 10)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, match_id, innings, over_number),
  FOREIGN KEY (match_id, innings) REFERENCES innings (match_id, number)
);

CREATE TABLE chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches (id),
  user_id uuid NOT NULL REFERENCES users (id),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_match_id_idx ON chat_messages (match_id, id);

CREATE TABLE jobs (
  key text PRIMARY KEY,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
