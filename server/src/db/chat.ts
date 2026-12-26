import type { Pool } from 'pg';

export type ChatMessage = { id: string; userId: string; name: string; text: string; createdAt: string };
export const chatLimit = { attempts: 5, seconds: 10 };

// Returns 0 when the attempt is allowed, otherwise the seconds to wait.
export async function recordChatAttempt(pool: Pool, userId: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Concurrent posts from one fan queue here, so each sees the attempts before it.
    await client.query('SELECT pg_advisory_xact_lock(420302, hashtext($1))', [userId]);
    await client.query('DELETE FROM chat_attempts WHERE user_id = $1 AND created_at <= clock_timestamp() - make_interval(secs => $2)', [userId, chatLimit.seconds]);
    const { rows: [recent] } = await client.query<{ attempts: number; wait: number | null }>(`
      SELECT count(*)::integer AS attempts,
        ceil(extract(epoch FROM min(created_at) + make_interval(secs => $2) - clock_timestamp()))::integer AS wait
      FROM chat_attempts WHERE user_id = $1
    `, [userId, chatLimit.seconds]);
    const allowed = recent.attempts < chatLimit.attempts;
    if (allowed) await client.query('INSERT INTO chat_attempts (user_id) VALUES ($1)', [userId]);
    await client.query('COMMIT');
    return allowed ? 0 : Math.max(1, recent.wait ?? 1);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function saveChatMessage(pool: Pool, matchId: string, user: { id: string; name: string }, text: string): Promise<ChatMessage> {
  const { rows: [saved] } = await pool.query<{ id: string; createdAt: Date }>(
    'INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3) RETURNING id, created_at AS "createdAt"', [matchId, user.id, text],
  );
  return { id: saved.id, userId: user.id, name: user.name, text, createdAt: saved.createdAt.toISOString() };
}

export async function readRecentChat(pool: Pool, matchId: string) {
  const { rows } = await pool.query<ChatMessage>(`
    SELECT m.id, m.user_id AS "userId", u.name, m.text, m.created_at AS "createdAt"
    FROM chat_messages m JOIN users u ON u.id = m.user_id
    WHERE m.match_id = $1 ORDER BY m.id DESC LIMIT 50
  `, [matchId]);
  return rows.reverse();
}
