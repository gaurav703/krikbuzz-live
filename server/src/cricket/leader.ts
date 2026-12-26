import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';

const lockId = 420303;
const checkMs = 1000;

// Runs `work` on one replica at a time. PostgreSQL ties an advisory lock to its
// session, so it needs a dedicated connection and is released if the process dies.
export function runAsLeader(connectionString: string, work: () => () => Promise<void>) {
  const stopping = new AbortController();
  const { signal } = stopping;
  const pause = () => sleep(checkMs, undefined, { signal }).catch(() => undefined);

  async function hold() {
    const client = new pg.Client({ connectionString, keepAlive: true, connectionTimeoutMillis: 5000, query_timeout: 5000 });
    let stopWork: (() => Promise<void>) | undefined;
    // Without a listener a dropped connection would crash the process. The next check fails instead.
    client.on('error', () => undefined);
    try {
      await client.connect();
      // Let PostgreSQL notice a leader that vanished without closing its connection.
      await client.query('SET tcp_keepalives_idle = 5; SET tcp_keepalives_interval = 5; SET tcp_keepalives_count = 2');
      while (!signal.aborted && !stopWork) {
        const { rows: [{ leader }] } = await client.query<{ leader: boolean }>(
          'SELECT pg_try_advisory_lock($1, hashtext(current_schema())) AS leader', [lockId],
        );
        if (leader) {
          console.log('This replica is running the simulator.');
          stopWork = work();
        } else {
          await pause();
        }
      }
      while (!signal.aborted) {
        await pause();
        await client.query('SELECT 1');
      }
    } catch (error) {
      console.error('Simulator leader connection failed:', error instanceof Error ? error.message : 'Unknown error');
    } finally {
      // Stop bowling before releasing the lock. If the lock was already lost, the
      // simulator's row lock and timing check still prevent duplicate deliveries.
      await stopWork?.();
      await client.end().catch(() => undefined);
    }
  }

  const running = (async () => {
    while (!signal.aborted) {
      await hold();
      await pause();
    }
  })();
  return async () => {
    stopping.abort();
    await running;
  };
}
