ALTER TABLE deliveries
  ADD COLUMN commentary_source text CHECK (commentary_source IN ('ai', 'fallback'));

CREATE TABLE chat_attempts (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_attempts_user_idx ON chat_attempts (user_id, created_at);

CREATE INDEX jobs_ready_idx ON jobs (kind, available_at) WHERE completed_at IS NULL;
