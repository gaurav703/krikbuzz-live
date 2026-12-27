import type { Pool } from 'pg';
import { matchBreakMs, type MatchControl } from '../cricket/control.ts';

const columns = 'bowling_mode AS mode, ball_interval_seconds AS "intervalSeconds"';

export async function readControl(pool: Pool, matchId: string) {
  const { rows } = await pool.query<MatchControl>(`SELECT ${columns} FROM matches WHERE id = $1`, [matchId]);
  return rows[0];
}

export async function saveControl(pool: Pool, matchId: string, { mode, intervalSeconds }: Partial<MatchControl>) {
  const { rows } = await pool.query<MatchControl>(`
    UPDATE matches SET bowling_mode = coalesce($2, bowling_mode),
      ball_interval_seconds = coalesce($3, ball_interval_seconds),
      manual_since = CASE WHEN $2 = 'manual' THEN clock_timestamp() ELSE manual_since END
    WHERE id = $1 RETURNING ${columns}
  `, [matchId, mode ?? null, intervalSeconds ?? null]);
  return rows[0];
}

// `nextMatchIn` is set only after a finished match: seconds until the next one, or null when it waits for the admin.
export async function readPulse(pool: Pool, matchId: string) {
  const { rows: [match] } = await pool.query<{ latestSeq: number; mode: MatchControl['mode']; restedMs: number; over: boolean }>(`
    SELECT m.latest_seq AS "latestSeq", m.bowling_mode AS mode,
      (extract(epoch FROM clock_timestamp() - m.last_delivery_at) * 1000)::float AS "restedMs",
      coalesce(i.completed AND i.number % 2 = 0, false) AS over
    FROM matches m LEFT JOIN LATERAL (
      SELECT number, completed FROM innings WHERE match_id = m.id ORDER BY number DESC LIMIT 1
    ) i ON true WHERE m.id = $1
  `, [matchId]);
  if (!match) return;
  if (!match.over) return { latestSeq: match.latestSeq };
  const nextMatchIn = match.mode === 'manual' ? null : Math.max(0, Math.ceil((matchBreakMs - match.restedMs) / 1000));
  return { latestSeq: match.latestSeq, nextMatchIn };
}
