-- Fans can predict the first over of an innings before its row exists.
ALTER TABLE predictions
  DROP CONSTRAINT predictions_match_id_innings_fkey,
  ADD FOREIGN KEY (match_id) REFERENCES matches (id),
  ADD CHECK (innings > 0),
  -- Pending: points is null and voided is false. An over that is never bowled is voided.
  ADD COLUMN voided boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT voided OR points IS NULL);

CREATE INDEX predictions_over_idx ON predictions (match_id, innings, over_number);
CREATE INDEX deliveries_over_idx ON deliveries (match_id, innings, over_number);
