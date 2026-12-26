import type { Pool } from 'pg';

const pollMs = 400;

type QueuedJob = { key: string; kind: string; attempts: number; payload: unknown };
type Options<Job extends QueuedJob> = { pool: Pool; kinds: Job['kind'][]; concurrency: number; run: (job: Job) => Promise<void> };

export const discardJob = (pool: Pool, key: string) => pool.query('DELETE FROM jobs WHERE key = $1', [key]);
export const retryJob = (pool: Pool, key: string) => pool.query("UPDATE jobs SET available_at = now() + interval '1 second' WHERE key = $1", [key]);

// `run` must delete its job when finished, or put it back with retryJob.
export function startQueue<Job extends QueuedJob>({ pool, kinds, concurrency, run }: Options<Job>) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling: Promise<void> = Promise.resolve();
  const running = new Set<Promise<void>>();

  async function poll() {
    let full = false;
    try {
      const free = concurrency - running.size;
      if (free > 0) {
        // Claiming moves available_at forward, so a crashed worker's job becomes available again.
        // SKIP LOCKED lets replicas share the queue without running a job twice.
        const { rows } = await pool.query<Job>(`
          UPDATE jobs SET attempts = attempts + 1, available_at = now() + interval '30 seconds'
          WHERE key IN (
            SELECT key FROM jobs WHERE kind = ANY($2) AND completed_at IS NULL AND available_at <= now()
            ORDER BY available_at LIMIT $1 FOR UPDATE SKIP LOCKED
          ) RETURNING key, kind, attempts, payload
        `, [free, kinds]);
        full = rows.length === free;
        for (const job of rows) {
          const task = run(job)
            .catch((error) => console.error(`Job ${job.key} failed:`, error instanceof Error ? error.message : 'Unknown error'))
            .finally(() => running.delete(task));
          running.add(task);
        }
      }
    } catch (error) {
      console.error('Job queue failed:', error instanceof Error ? error.message : 'Unknown error');
    }
    // Look again soon after a full batch, so a long queue isn't limited by the poll interval.
    if (!stopped) timer = setTimeout(() => { polling = poll(); }, full ? 50 : pollMs);
  }

  polling = poll();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await polling;
    await Promise.all(running);
  };
}
