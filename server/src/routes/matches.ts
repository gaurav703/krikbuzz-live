import { parseSince, readBalls } from '../db/balls.ts';
import { readLatestRecap } from '../db/recaps.ts';
import { Router } from 'express';
import type { Pool } from 'pg';
import { demoMatchId, initialInnings, scoreboard } from '../cricket/rules.ts';
import { simulateDemoBall, type Ball, type PublishBall } from '../cricket/simulator.ts';
import { authenticatedUser } from './auth.ts';

export function matchRoutes(pool: Pool, publish: PublishBall) {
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
    const since = parseSince(request.query.since);
    if (since === null) {
      response.status(400).json({ error: 'since must be a non-negative delivery sequence number.' });
      return;
    }
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    const balls = await readBalls(pool, request.params.id, since);
    response.json({ balls });
  });

  router.get('/:id/recap', async (request, response) => {
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    response.json({ recap: await readLatestRecap(pool, request.params.id) });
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
    const result = await simulateDemoBall(pool, { manual: true });
    if (result.ball) publish(demoMatchId, result.ball, result.settled);
    response.json({ ball: result.ball });
  });
  return router;
}
