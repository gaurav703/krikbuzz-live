import { Router } from 'express';
import type { Pool } from 'pg';
import { buckets } from '../cricket/predictions.ts';
import { oversPerInnings } from '../cricket/rules.ts';
import { readLeaderboard, readPredictions, submitPrediction } from '../db/predictions.ts';
import { authenticatedUser } from './auth.ts';

const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 2147483647;

export function predictionRoutes(pool: Pool) {
  const router = Router();

  router.get('/:id/leaderboard', async (request, response) => {
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    response.json({ leaderboard: await readLeaderboard(pool, request.params.id) });
  });

  router.get('/:id/predictions', async (request, response) => {
    const user = await authenticatedUser(pool, request);
    if (!user) {
      response.status(401).json({ error: 'Log in to continue.' });
      return;
    }
    response.json({ predictions: await readPredictions(pool, request.params.id, user.id) });
  });

  router.post('/:id/predictions', async (request, response) => {
    const user = await authenticatedUser(pool, request);
    if (!user) {
      response.status(401).json({ error: 'Log in to continue.' });
      return;
    }
    // An admin can choose the next ball, so their pick would not be a fair guess.
    if (user.role === 'admin') {
      response.status(403).json({ error: 'Admins run the match, so they can’t make predictions.' });
      return;
    }
    const { innings, over, bucket: guess } = request.body ?? {};
    const bucket = buckets.find((name) => name === guess);
    if (!isPositiveInteger(innings) || !isPositiveInteger(over) || over > oversPerInnings || !bucket) {
      response.status(400).json({ error: `Send an innings, an over from 1 to ${oversPerInnings}, and a bucket of ${buckets.join(', ')}.` });
      return;
    }
    const result = await submitPrediction(pool, { userId: user.id, matchId: request.params.id, innings, over, bucket });
    if (result === 'accepted') {
      response.status(201).json({ prediction: { innings, over, bucket, points: null, voided: false } });
    } else if (result === 'no-match') {
      response.status(404).json({ error: 'Match not found.' });
    } else if (result === 'not-open') {
      response.status(400).json({ error: 'Predictions are not open for that innings yet.' });
    } else {
      const error = result === 'duplicate' ? 'You already predicted this over.' : 'That over has started. Predictions are locked.';
      response.status(409).json({ error, code: result });
    }
  });

  return router;
}
