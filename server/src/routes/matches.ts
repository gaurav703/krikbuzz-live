import { parseSince, readBalls, readCurrentMatchBalls } from '../db/balls.ts';
import { readLatestRecap } from '../db/recaps.ts';
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { intervalOptions, parseControl, parseOutcome } from '../cricket/control.ts';
import { buildScorecard } from '../cricket/scorecard.ts';
import { readControl, saveControl } from '../db/control.ts';
import type { Broadcast } from '../realtime/hub.ts';
import { demoMatchId, initialInnings, scoreboard } from '../cricket/rules.ts';
import { simulateDemoBall, type Ball, type PublishBall } from '../cricket/simulator.ts';
import { authenticatedUser } from './auth.ts';

export function matchRoutes(pool: Pool, publish: PublishBall, broadcast: Broadcast, noteVisit: (matchId: string) => void) {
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
    noteVisit(demoMatchId);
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
    noteVisit(request.params.id);
    const balls = await readBalls(pool, request.params.id, since);
    response.json({ balls });
  });

  router.get('/:id/scorecard', async (request, response) => {
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    noteVisit(request.params.id);
    response.json({ scorecard: buildScorecard(await readCurrentMatchBalls(pool, request.params.id)) });
  });

  router.get('/:id/recap', async (request, response) => {
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    response.json({ recap: await readLatestRecap(pool, request.params.id) });
  });

  // Sends the error itself and returns false when the request may not continue.
  async function allowAdmin(request: Request, response: Response) {
    const user = await authenticatedUser(pool, request);
    if (!user) response.status(401).json({ error: 'Log in to continue.' });
    else if (user.role !== 'admin') response.status(403).json({ error: 'Admin access required.' });
    else if (request.params.id !== demoMatchId) response.status(404).json({ error: 'Match not found.' });
    else return true;
    return false;
  }

  router.get('/:id/control', async (request, response) => {
    if (await allowAdmin(request, response)) response.json({ control: await readControl(pool, demoMatchId) });
  });

  router.patch('/:id/control', async (request, response) => {
    if (!await allowAdmin(request, response)) return;
    const change = parseControl(request.body);
    if (!change) {
      response.status(400).json({ error: `Send a mode of automatic or manual, or an intervalSeconds of ${intervalOptions.join(', ')}.` });
      return;
    }
    const control = await saveControl(pool, demoMatchId, change);
    broadcast(demoMatchId, { type: 'control', control });
    response.json({ control });
  });

  router.post('/:id/simulate', async (request, response) => {
    if (!await allowAdmin(request, response)) return;
    const choice = parseOutcome(request.body);
    if (!choice) {
      response.status(400).json({ error: 'Send an outcome of 0, 1, 2, 3, 4, 6, wide or wicket, or leave it out for a random ball.' });
      return;
    }
    const result = await simulateDemoBall(pool, { manual: true, ...choice });
    if (result.ball) publish(demoMatchId, result.ball, result.settled);
    response.json({ ball: result.ball });
  });
  return router;
}
