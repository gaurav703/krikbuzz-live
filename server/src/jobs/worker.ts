import type { Pool } from 'pg';
import { aiLine, factualLine } from '../ai/commentary.ts';
import { AiError, type Ai } from '../ai/gemini.ts';
import { pickHighlights } from '../ai/recap.ts';
import { inningsFacts } from '../cricket/recap.ts';
import type { Ball } from '../cricket/simulator.ts';
import { readBalls, readInningsBalls } from '../db/balls.ts';
import type { Recap } from '../db/recaps.ts';
import type { Broadcast } from '../realtime/hub.ts';
import { discardJob, retryJob, startQueue } from './queue.ts';

const maxAttempts = 2;
const staleMs = 20_000;
const rateLimitPauseMs = 60_000;
// Chat and questions share the provider's request limit, so commentary uses only a small part of it.
const commentaryCallsPerMinute = 5;

const isKeyBall = (ball: Ball) => ball.wicket || ball.batRuns === 4 || ball.batRuns === 6;

type Job = { key: string; attempts: number } & (
  { kind: 'commentary'; payload: { matchId: string; seq: number } } | { kind: 'recap'; payload: { matchId: string; innings: number } }
);
type Options = { pool: Pool; ai: Ai; hasFans: (matchId: string) => boolean; broadcast: Broadcast };

// The simulator adds jobs in its delivery transaction and never waits for this worker.
export function startJobWorker({ pool, ai, hasFans, broadcast }: Options) {
  let pausedUntil = 0;
  let commentaryCalls: number[] = [];

  function takeCommentaryCall() {
    const now = Date.now();
    commentaryCalls = commentaryCalls.filter((time) => now - time < 60_000);
    if (commentaryCalls.length >= commentaryCallsPerMinute) return false;
    commentaryCalls.push(now);
    return true;
  }

  // Returns null when the caller should use its factual fallback, or 'retry' when the job was put back.
  async function askAi<T>({ key, attempts, payload: { matchId } }: Job, ball: Ball, ask: () => Promise<T | null>): Promise<T | null | 'retry'> {
    // Skip the provider when nobody is watching, when it asked us to slow down,
    // or when the ball is too old for the result to matter.
    const fresh = Date.now() - new Date(ball.createdAt).getTime() < staleMs;
    if (!ai.configured || !fresh || attempts > maxAttempts || Date.now() < pausedUntil || !hasFans(matchId)) return null;
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      console.error(`Job ${key} failed:`, error.message);
      if (error.kind === 'rate-limited') pausedUntil = Date.now() + rateLimitPauseMs;
      if (error.kind !== 'unavailable' || attempts >= maxAttempts) return null;
      await retryJob(pool, key);
      return 'retry';
    }
  }

  async function writeCommentary(job: Extract<Job, { kind: 'commentary' }>) {
    const { matchId, seq } = job.payload;
    const [ball] = await readBalls(pool, matchId, seq - 1, 1);
    if (!ball || ball.seq !== seq || ball.commentary) return void await discardJob(pool, job.key);
    const line = isKeyBall(ball) ? await askAi(job, ball, async () => takeCommentaryCall() ? aiLine(ai, ball) : null) : null;
    if (line === 'retry') return;
    const source = line ? 'ai' : 'fallback';
    const commentary = line ?? factualLine(ball);
    const saved = await pool.query(`
      WITH finished AS (DELETE FROM jobs WHERE key = $1)
      UPDATE deliveries SET commentary = $4, commentary_source = $5 WHERE match_id = $2 AND seq = $3 AND commentary IS NULL
    `, [job.key, matchId, seq, commentary, source]);
    if (saved.rowCount) broadcast(matchId, { type: 'commentary', ballSeq: seq, commentary, source });
  }

  async function writeRecap(job: Extract<Job, { kind: 'recap' }>) {
    const { matchId, innings } = job.payload;
    const balls = await readInningsBalls(pool, matchId, innings);
    const last = balls.at(-1);
    if (!last?.score.completed) return void await discardJob(pool, job.key);
    const facts = inningsFacts(balls);
    const picked = await askAi(job, last, () => pickHighlights(ai, facts));
    if (picked === 'retry') return;
    const recap: Recap = {
      innings,
      score: last.score,
      highlights: picked ?? facts.slice(0, 3).map(({ text }) => text),
      source: picked ? 'ai' : 'fallback',
    };
    const saved = await pool.query(`
      WITH finished AS (DELETE FROM jobs WHERE key = $1)
      INSERT INTO innings_recaps (match_id, innings, highlights, source) VALUES ($2, $3, $4, $5) ON CONFLICT DO NOTHING
    `, [job.key, matchId, innings, JSON.stringify(recap.highlights), recap.source]);
    if (saved.rowCount) broadcast(matchId, { type: 'recap', recap });
  }

  return startQueue<Job>({ pool, kinds: ['commentary', 'recap'], concurrency: 4, run: (job) => job.kind === 'recap' ? writeRecap(job) : writeCommentary(job) });
}
