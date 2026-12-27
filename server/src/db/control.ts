import type { Pool } from 'pg';
import type { MatchControl } from '../cricket/control.ts';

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
