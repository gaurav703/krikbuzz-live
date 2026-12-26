import { Router } from 'express';
import type { Pool } from 'pg';
import { AiError, type Ai } from '../ai/gemini.ts';
import { isAbusive } from '../ai/moderation.ts';
import { readRecentChat, recordChatAttempt, saveChatMessage } from '../db/chat.ts';
import type { Broadcast } from '../realtime/hub.ts';
import { authenticatedUser } from './auth.ts';

const maxLength = 280;

export function chatRoutes(pool: Pool, ai: Ai, broadcast: Broadcast) {
  const router = Router();
  const matchExists = async (id: string) => Boolean((await pool.query('SELECT 1 FROM matches WHERE id = $1', [id])).rowCount);

  router.get('/:id/chat', async (request, response) => {
    if (!await matchExists(request.params.id)) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    response.json({ messages: await readRecentChat(pool, request.params.id) });
  });

  router.post('/:id/chat', async (request, response) => {
    const user = await authenticatedUser(pool, request);
    if (!user) {
      response.status(401).json({ error: 'Log in to continue.' });
      return;
    }
    const matchId = request.params.id;
    if (!await matchExists(matchId)) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    // PostgreSQL text cannot hold NUL. Other control characters would only distort the chat.
    const text = typeof request.body?.text === 'string' ? request.body.text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
    if (!text || text.length > maxLength) {
      response.status(400).json({ error: `Write a message of 1 to ${maxLength} characters.` });
      return;
    }
    const wait = await recordChatAttempt(pool, user.id);
    if (wait) {
      response.set('Retry-After', String(wait)).status(429).json({ error: `You’re sending messages too quickly. Try again in ${wait} seconds.` });
      return;
    }
    try {
      if (await isAbusive(ai, text)) {
        response.status(422).json({ error: 'That message breaks the chat rules and wasn’t posted.' });
        return;
      }
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      console.error('Chat moderation failed:', error.message);
      response.set('Retry-After', '5').status(503).json({ error: 'We couldn’t check your message, so it wasn’t posted. Try again in a moment.' });
      return;
    }
    const message = await saveChatMessage(pool, matchId, user, text);
    broadcast(matchId, { type: 'chat', message });
    response.status(201).json({ message });
  });

  return router;
}
