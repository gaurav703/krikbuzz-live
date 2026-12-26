ALTER TABLE matches ADD COLUMN last_delivery_at timestamptz;

ALTER TABLE innings
  ADD COLUMN completed boolean NOT NULL DEFAULT false,
  ADD COLUMN striker_index smallint NOT NULL DEFAULT 0 CHECK (striker_index BETWEEN 0 AND 10),
  ADD COLUMN non_striker_index smallint NOT NULL DEFAULT 1 CHECK (non_striker_index BETWEEN 0 AND 10),
  ADD COLUMN free_hit boolean NOT NULL DEFAULT false;

ALTER TABLE deliveries
  ADD COLUMN extra_type text CHECK (extra_type IN ('wide', 'no-ball')),
  ADD COLUMN score_after jsonb;
