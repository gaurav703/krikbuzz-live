import { Router } from 'express';
import type { Pool } from 'pg';
import { demoMatchId, initialInnings, scoreboard } from '../cricket/rules.ts';
import { simulateDemoBall, type Ball } from '../cricket/simulator.ts';
import { authenticatedUser } from './auth.ts';

export function matchRoutes(pool: Pool) {
  const router = Router();
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/', async (_request, response) => {
    const { rows } = await pool.query<{ id: string; name: string; latestSeq: number; score: Ball['score'] | null }>(`
      SELECT m.id, m.name, m.latest_seq AS "latestSeq", d.score_after AS score
      FROM matches m LEFT JOIN deliveries d ON d.match_id = m.id AND d.seq = m.latest_seq ORDER BY m.id
    `);
    const matches = rows.map((match) => ({ ...match, score: match.score ?? (match.id === demoMatchId ? scoreboard(initialInnings(), null) : null) }));
    response.json({ matches });
  });

  router.get('/:id/balls', async (request, response) => {
    const raw = request.query.since;
    const since = raw === undefined ? 0 : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(since) || since < 0 || since > 2147483647) {
      response.status(400).json({ error: 'since must be a non-negative delivery sequence number.' });
      return;
    }
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    const { rows } = await pool.query<Ball>(`
      SELECT 'ball' AS type, seq, innings, over_number AS "over", batter, bowler, bat_runs AS "batRuns", extras,
        legal, wicket, extra_type AS "extraType", created_at AS "createdAt", score_after AS score
      FROM deliveries WHERE match_id = $1 AND seq > $2 ORDER BY seq
    `, [request.params.id, since]);
    response.json({ balls: rows });
  });

  router.post('/:id/simulate', async (request, response) => {
    const user = await authenticatedUser(pool, request);
    if (!user) {
      response.status(401).json({ error: 'Log in to continue.' });
      return;
    }
    if (user.role !== 'admin') {
      response.status(403).json({ error: 'Admin access required.' });
      return;
    }
    if (request.params.id !== demoMatchId) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    const { ball } = await simulateDemoBall(pool, { manual: true });
    response.json({ ball });
  });
  return router;
}
