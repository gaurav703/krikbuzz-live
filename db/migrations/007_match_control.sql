-- Both replicas read these, so an admin's choice survives restarts and leader changes.
ALTER TABLE matches
  ADD COLUMN bowling_mode text NOT NULL DEFAULT 'automatic' CHECK (bowling_mode IN ('automatic', 'manual')),
  ADD COLUMN ball_interval_seconds smallint NOT NULL DEFAULT 2 CHECK (ball_interval_seconds IN (2, 3, 5, 10, 20, 30)),
  ADD COLUMN manual_since timestamptz;
