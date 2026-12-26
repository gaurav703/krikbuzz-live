import type { Pool } from 'pg';
import type { Ball } from '../cricket/simulator.ts';

export type Recap = { innings: number; score: Ball['score']; highlights: string[]; source: 'ai' | 'fallback' };

export async function readLatestRecap(pool: Pool, matchId: string) {
  const { rows } = await pool.query<Recap>(`
    SELECT r.innings, r.highlights, r.source, (
      SELECT d.score_after FROM deliveries d WHERE d.match_id = r.match_id AND d.innings = r.innings ORDER BY d.seq DESC LIMIT 1
    ) AS score
    FROM innings_recaps r WHERE r.match_id = $1 ORDER BY r.innings DESC LIMIT 1
  `, [matchId]);
  return rows[0] ?? null;
}
