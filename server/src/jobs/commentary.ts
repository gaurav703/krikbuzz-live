import type { Pool } from 'pg';
import { aiLine, factualLine } from '../ai/commentary.ts';
import { AiError, type Ai } from '../ai/gemini.ts';
import { readBalls } from '../db/balls.ts';
import type { Broadcast } from '../realtime/hub.ts';

const pollMs = 400;
const concurrency = 4;
const maxAttempts = 2;
const staleMs = 20_000;
const rateLimitPauseMs = 60_000;

type Job = { key: string; attempts: number; payload: { matchId: string; seq: number } };
type Options = { pool: Pool; ai: Ai; hasFans: (matchId: string) => boolean; broadcast: Broadcast };

// The simulator adds one job per delivery and never waits for this worker.
export function startCommentaryWorker({ pool, ai, hasFans, broadcast }: Options) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pausedUntil = 0;
  let polling: Promise<void> = Promise.resolve();
  const running = new Set<Promise<void>>();

  async function run({ key, attempts, payload: { matchId, seq } }: Job) {
    const [ball] = await readBalls(pool, matchId, seq - 1, 1);
    if (!ball || ball.seq !== seq || ball.commentary) {
      await pool.query('DELETE FROM jobs WHERE key = $1', [key]);
      return;
    }
    let line: string | null = null;
    // Skip the provider when nobody is watching, when it asked us to slow down,
    // or when the ball is too old for its commentary to matter.
    const fresh = Date.now() - new Date(ball.createdAt).getTime() < staleMs;
    if (ai.configured && fresh && attempts <= maxAttempts && Date.now() >= pausedUntil && hasFans(matchId)) {
      try {
        line = await aiLine(ai, ball);
      } catch (error) {
        if (!(error instanceof AiError)) throw error;
        console.error(`Commentary for ball ${seq} failed:`, error.message);
        if (error.kind === 'rate-limited') pausedUntil = Date.now() + rateLimitPauseMs;
        if (error.kind === 'unavailable' && attempts < maxAttempts) {
          await pool.query("UPDATE jobs SET available_at = now() + interval '1 second' WHERE key = $1", [key]);
          return;
        }
      }
    }
    const source = line ? 'ai' : 'fallback';
    const commentary = line ?? factualLine(ball);
    const saved = await pool.query(`
      WITH finished AS (DELETE FROM jobs WHERE key = $1)
      UPDATE deliveries SET commentary = $4, commentary_source = $5 WHERE match_id = $2 AND seq = $3 AND commentary IS NULL
    `, [key, matchId, seq, commentary, source]);
    if (saved.rowCount) broadcast(matchId, { type: 'commentary', ballSeq: seq, commentary, source });
  }

  async function poll() {
    try {
      const free = concurrency - running.size;
      if (free > 0) {
        // Claiming moves available_at forward, so a crashed worker's job becomes available again.
        const { rows } = await pool.query<Job>(`
          UPDATE jobs SET attempts = attempts + 1, available_at = now() + interval '30 seconds'
          WHERE key IN (
            SELECT key FROM jobs WHERE kind = 'commentary' AND completed_at IS NULL AND available_at <= now()
            ORDER BY available_at LIMIT $1 FOR UPDATE SKIP LOCKED
          ) RETURNING key, attempts, payload
        `, [free]);
        for (const job of rows) {
          const task = run(job)
            .catch((error) => console.error('Commentary job failed:', error instanceof Error ? error.message : 'Unknown error'))
            .finally(() => running.delete(task));
          running.add(task);
        }
      }
    } catch (error) {
      console.error('Commentary worker failed:', error instanceof Error ? error.message : 'Unknown error');
    }
    if (!stopped) timer = setTimeout(() => { polling = poll(); }, pollMs);
  }

  polling = poll();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await polling;
    await Promise.all(running);
  };
}
