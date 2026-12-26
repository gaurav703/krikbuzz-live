import { Router } from 'express';
import type { Pool } from 'pg';
import { classifyQuestion } from '../ai/ask.ts';
import { AiError, type Ai } from '../ai/gemini.ts';
import { answerQuery } from '../cricket/stats.ts';
import { readCurrentMatchBalls } from '../db/balls.ts';
import { createAddressLimit } from './rate-limit.ts';

const maxLength = 300;

export function askRoutes(pool: Pool, ai: Ai) {
  const router = Router();
  // Questions are open to guests, so cap provider calls per address.
  const allowed = createAddressLimit(20, 60_000);

  router.post('/:id/ask', async (request, response) => {
    const question = typeof request.body?.question === 'string' ? request.body.question.trim() : '';
    if (!question || question.length > maxLength) {
      response.status(400).json({ error: `Ask a question of 1 to ${maxLength} characters.` });
      return;
    }
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    if (!allowed(request, response)) return;
    try {
      const query = await classifyQuestion(ai, question);
      const balls = query.topic === 'unsupported' ? [] : await readCurrentMatchBalls(pool, request.params.id);
      response.json({ answer: answerQuery(balls, query) });
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      console.error('Question routing failed:', error.message);
      response.set('Retry-After', '5').status(503).json({ error: 'Ask the match is unavailable right now. Try again in a moment.' });
    }
  });

  return router;
}
