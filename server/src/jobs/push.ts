import type { Pool } from 'pg';
import { sendNotification } from 'web-push';
import { readBalls } from '../db/balls.ts';
import { discardJob, retryJob, startQueue } from './queue.ts';

const maxAttempts = 3;
const staleMs = 60_000;

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type SendPush = (subscription: Subscription, payload: string) => Promise<unknown>;
type Job = { key: string; attempts: number } & (
  { kind: 'wicket'; payload: { matchId: string; seq: number } } | { kind: 'push'; payload: { matchId: string; seq: number; subscriptionId: string } }
);

export function createPush(env: NodeJS.ProcessEnv = process.env): { publicKey: string | null; send: SendPush } {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey || !privateKey || !subject) {
    return { publicKey: null, send: async () => { throw new Error('Web Push is not configured'); } };
  }
  const vapidDetails = { subject, publicKey, privateKey };
  return {
    publicKey,
    send: (subscription, payload) => sendNotification(subscription, payload, { vapidDetails, TTL: 60, urgency: 'high', timeout: 8000 }),
  };
}

export function startPushWorker({ pool, send }: { pool: Pool; send: SendPush }) {
  // One wicket becomes one job per subscription, so a slow or expired browser can't affect the others.
  async function fanOut({ key, payload: { matchId, seq } }: Extract<Job, { kind: 'wicket' }>) {
    await pool.query(`
      WITH finished AS (DELETE FROM jobs WHERE key = $1)
      INSERT INTO jobs (key, kind, payload)
      SELECT 'push:' || $2::text || ':' || $3::integer || ':' || id, 'push', jsonb_build_object('matchId', $2::text, 'seq', $3::integer, 'subscriptionId', id)
      FROM push_subscriptions WHERE match_id = $2 ON CONFLICT DO NOTHING
    `, [key, matchId, seq]);
  }

  async function deliver({ key, attempts, payload: { matchId, seq, subscriptionId } }: Extract<Job, { kind: 'push' }>) {
    const [[ball], { rows: [subscription] }] = await Promise.all([
      readBalls(pool, matchId, seq - 1, 1),
      pool.query<{ endpoint: string; p256dh: string; auth: string }>('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE id = $1', [subscriptionId]),
    ]);
    if (ball?.seq === seq && subscription && Date.now() - new Date(ball.createdAt).getTime() < staleMs) {
      const { endpoint, p256dh, auth } = subscription;
      const { score } = ball;
      try {
        await send({ endpoint, keys: { p256dh, auth } }, JSON.stringify({
          seq,
          title: `Wicket! ${ball.batter} is out`,
          body: `${score.battingTeam} ${score.runs}/${score.wickets} after ${score.overs} overs. Bowler: ${ball.bowler}.`,
        }));
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [subscriptionId]);
        } else {
          console.error('Wicket alert failed:', status ?? (error instanceof Error ? error.message : 'Unknown error'));
          const temporary = !status || status === 429 || status >= 500;
          if (temporary && attempts < maxAttempts) return void await retryJob(pool, key);
        }
      }
    }
    await discardJob(pool, key);
  }

  return startQueue<Job>({ pool, kinds: ['wicket', 'push'], concurrency: 10, run: (job) => job.kind === 'wicket' ? fanOut(job) : deliver(job) });
}
