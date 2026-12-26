import type { Pool } from 'pg';
import type { Ball } from '../cricket/simulator.ts';

const ballColumns = `'ball' AS type, seq, innings, over_number AS "over", batter, bowler, bat_runs AS "batRuns", extras,
  legal, wicket, extra_type AS "extraType", created_at AS "createdAt", score_after AS score, commentary`;

export function parseSince(value: unknown): number | null {
  if (value === undefined) return 0;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const seq = Number(value);
  return Number.isSafeInteger(seq) && seq <= 2147483647 ? seq : null;
}

export async function readBalls(pool: Pool, matchId: string, since: number, limit: number | null = null) {
  const { rows } = await pool.query<Ball>(`
    SELECT ${ballColumns}
    FROM deliveries WHERE match_id = $1 AND seq > $2 ORDER BY seq LIMIT $3
  `, [matchId, since, limit]);
  return rows;
}

export async function readInningsBalls(pool: Pool, matchId: string, innings: number) {
  const { rows } = await pool.query<Ball>(`
    SELECT ${ballColumns}
    FROM deliveries WHERE match_id = $1 AND innings = $2 ORDER BY seq
  `, [matchId, innings]);
  return rows;
}

// A match is two innings, numbered 1-2, 3-4 and so on.
export async function readCurrentMatchBalls(pool: Pool, matchId: string) {
  const { rows } = await pool.query<Ball>(`
    SELECT ${ballColumns}
    FROM deliveries WHERE match_id = $1 AND innings > (
      SELECT (max(number) - 1) / 2 * 2 FROM innings WHERE match_id = $1
    ) ORDER BY seq
  `, [matchId]);
  return rows;
}
