CREATE TABLE innings_recaps (
  match_id text NOT NULL,
  innings integer NOT NULL,
  highlights jsonb NOT NULL CHECK (jsonb_array_length(highlights) = 3),
  source text NOT NULL CHECK (source IN ('ai', 'fallback')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, innings),
  FOREIGN KEY (match_id, innings) REFERENCES innings (match_id, number)
);
