import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { createClient } from 'redis';
import type { Ball } from '../cricket/simulator.ts';
import type { Broadcast, MatchHub } from './hub.ts';

const presenceMs = 5000;
const quietMs = 3000;

type Event = { origin: string; matchId: string } & (
  { kind: 'ball'; ball: Ball } | { kind: 'update'; update: Parameters<Broadcast>[1] } | { kind: 'watching' }
);

// Shares events between replicas. Each replica serves its own sockets directly and
// ignores its own events when Redis returns them, so local fans never depend on Redis.
export function createBus({ hub, pool, url, channel = 'krikbuzz:events' }: { hub: MatchHub; pool: Pool; url?: string; channel?: string }) {
  const origin = randomUUID();
  const lastBall = new Map<string, number>();
  const watchedElsewhere = new Map<string, number>();
  const publisher = url ? createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 5000, reconnectStrategy: (retries) => Math.min(5000, 200 * 2 ** Math.min(retries, 5)) },
  }) : null;
  const subscriber = publisher?.duplicate();

  let reportedDown = false;
  function reportError(error: unknown) {
    if (reportedDown) return;
    reportedDown = true;
    console.error('Redis is unavailable. Other replicas will catch up from PostgreSQL:', error instanceof Error ? error.message : 'Unknown error');
  }
  publisher?.on('error', reportError);
  publisher?.on('ready', () => {
    reportedDown = false;
    console.log('Redis fan-out is ready.');
  });
  subscriber?.on('error', reportError);

  function receive(message: string) {
    try {
      const event = JSON.parse(message) as Event;
      if (event.origin === origin) return;
      if (event.kind === 'watching') watchedElsewhere.set(event.matchId, Date.now());
      else if (event.kind === 'update') hub.broadcast(event.matchId, event.update);
      else {
        lastBall.set(event.matchId, Date.now());
        hub.publish(event.matchId, event.ball);
      }
    } catch (error) {
      console.error('Ignored an invalid Redis event:', error instanceof Error ? error.message : 'Unknown error');
    }
  }
  publisher?.connect().catch(reportError);
  subscriber?.connect().then(() => subscriber.subscribe(channel, receive)).catch(reportError);

  function send(event: Omit<Extract<Event, { kind: 'ball' }>, 'origin'> | Omit<Extract<Event, { kind: 'update' }>, 'origin'> | Omit<Extract<Event, { kind: 'watching' }>, 'origin'>) {
    if (publisher?.isReady) publisher.publish(channel, JSON.stringify({ origin, ...event })).catch(reportError);
  }

  function publishBall(matchId: string, ball: Ball) {
    lastBall.set(matchId, Date.now());
    hub.publish(matchId, ball);
    send({ kind: 'ball', matchId, ball });
  }

  const broadcast: Broadcast = (matchId, update) => {
    hub.broadcast(matchId, update);
    send({ kind: 'update', matchId, update });
  };

  // Any replica may pick up a match's AI jobs, so each one needs to know about fans elsewhere.
  const hasFans = (matchId: string) => hub.hasFans(matchId) || Date.now() - (watchedElsewhere.get(matchId) ?? 0) < presenceMs * 2.5;
  const presence = setInterval(() => {
    for (const matchId of hub.matchIds()) send({ kind: 'watching', matchId });
  }, presenceMs);

  // Redis doesn't store missed events. If a match goes quiet, check PostgreSQL.
  let checking = false;
  const catchUp = setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      for (const matchId of hub.matchIds()) {
        if (Date.now() - (lastBall.get(matchId) ?? 0) < quietMs) continue;
        const { rows: [match] } = await pool.query<{ latest_seq: number }>('SELECT latest_seq FROM matches WHERE id = $1', [matchId]);
        if (match) hub.catchUp(matchId, match.latest_seq);
      }
    } catch (error) {
      console.error('Match catch-up failed:', error instanceof Error ? error.message : 'Unknown error');
    } finally {
      checking = false;
    }
  }, 1000);

  function close() {
    clearInterval(presence);
    clearInterval(catchUp);
    publisher?.destroy();
    subscriber?.destroy();
  }
  return { publishBall, broadcast, hasFans, close };
}
