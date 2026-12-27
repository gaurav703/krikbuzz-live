import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { Pool } from 'pg';
import { WebSocket, WebSocketServer } from 'ws';
import type { Ball } from '../cricket/simulator.ts';
import { parseSince, readBalls } from '../db/balls.ts';

export type Broadcast = (matchId: string, update: { type: string; [field: string]: unknown }) => void;

const replayPageSize = 128;
const replicaId = randomUUID().slice(0, 8);
const maxBufferedBytes = 512 * 1024;

type Fan = {
  socket: WebSocket;
  cursor: number;
  latest: number;
  replaying: boolean;
};

function sendText(socket: WebSocket, message: string) {
  if (socket.readyState !== WebSocket.OPEN) return false;
  if (socket.bufferedAmount + Buffer.byteLength(message) > maxBufferedBytes) {
    socket.terminate();
    return false;
  }
  socket.send(message);
  return true;
}

function send(fan: Fan, seq: number, message: string) {
  if (!sendText(fan.socket, message)) return false;
  fan.cursor = seq;
  return true;
}

export type MatchHub = ReturnType<typeof createMatchHub>;

export function createMatchHub(server: Server, pool: Pool) {
  const sockets = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  const rooms = new Map<string, Set<Fan>>();
  const waitingForPong = new WeakSet<WebSocket>();

  const sendHeartbeat = (fan: Fan, nextMatchIn?: number | null) => sendText(fan.socket, JSON.stringify({ type: 'heartbeat', latestSeq: fan.cursor, nextMatchIn }));

  // While replay is running, new commits only advance the target. The DB stores
  // the intervening deliveries, so a slow fan needs no unbounded event buffer.
  async function replay(matchId: string, fan: Fan, joining: boolean) {
    fan.replaying = true;
    try {
      if (joining) {
        const { rows } = await pool.query<{ latest_seq: number }>(
          'SELECT latest_seq FROM matches WHERE id = $1', [matchId],
        );
        if (!rows.length || fan.cursor > rows[0].latest_seq) {
          fan.socket.close(1008, 'Unknown match or cursor ahead of match');
          return;
        }
        fan.latest = Math.max(fan.latest, rows[0].latest_seq);
      }

      while (fan.cursor < fan.latest && fan.socket.readyState === WebSocket.OPEN) {
        const balls = await readBalls(pool, matchId, fan.cursor, replayPageSize);
        if (!balls.length) throw new Error('Delivery history unavailable');
        for (const ball of balls) {
          if (ball.seq !== fan.cursor + 1) throw new Error('Gap in delivery history');
          if (!send(fan, ball.seq, JSON.stringify(ball))) return;
        }
      }
      // Tells a fan with nothing to replay that the connection works.
      if (joining) sendHeartbeat(fan);
    } catch (error) {
      console.error('Replay failed:', error instanceof Error ? error.message : 'Unknown error');
      fan.socket.close(1011, 'Replay unavailable');
    } finally {
      fan.replaying = false;
    }
  }

  // Lets the replica checks confirm which server accepted a socket.
  sockets.on('headers', (headers) => headers.push(`X-Replica: ${replicaId}`));

  sockets.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate());
    socket.on('pong', () => waitingForPong.delete(socket));
    const params = new URL(request.url!, 'http://localhost').searchParams;
    const matchId = params.get('matchId');
    const since = parseSince(params.get('since') ?? undefined);
    if (!matchId || params.getAll('matchId').length !== 1 || params.getAll('since').length > 1 || since === null) {
      socket.close(1008, 'Invalid matchId or since');
      return;
    }
    const fan: Fan = { socket, cursor: since, latest: since, replaying: true };
    const room = rooms.get(matchId) ?? new Set<Fan>();
    rooms.set(matchId, room);
    room.add(fan);
    socket.on('close', () => {
      room.delete(fan);
      if (!room.size) rooms.delete(matchId);
    });
    void replay(matchId, fan, true);
  });

  function publish(matchId: string, ball: Ball) {
    const room = rooms.get(matchId);
    if (!room) return;
    const message = JSON.stringify(ball);
    for (const fan of room) {
      if (ball.seq <= fan.cursor) continue;
      fan.latest = Math.max(fan.latest, ball.seq);
      if (fan.replaying) continue;
      if (ball.seq === fan.cursor + 1) send(fan, ball.seq, message);
      else void replay(matchId, fan, false);
    }
  }

  // For updates outside the delivery sequence. They are not replayed, so clients
  // reload the matching HTTP endpoint when they reconnect.
  const broadcast: Broadcast = (matchId, update) => {
    const message = JSON.stringify(update);
    for (const fan of rooms.get(matchId) ?? []) sendText(fan.socket, message);
  };

  // Replays stored balls to sockets that missed a notification. The others get a
  // heartbeat, so a slow, manual or finished match doesn't look like a lost connection.
  function catchUp(matchId: string, latest: number, nextMatchIn?: number | null) {
    for (const fan of rooms.get(matchId) ?? []) {
      fan.latest = Math.max(fan.latest, latest);
      if (fan.replaying) continue;
      if (fan.cursor < fan.latest) void replay(matchId, fan, false);
      else sendHeartbeat(fan, nextMatchIn);
    }
  }

  const matchIds = () => [...rooms.keys()];
  const hasFans = (matchId: string) => rooms.has(matchId);

  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (waitingForPong.has(socket)) {
        socket.terminate();
      } else if (socket.readyState === WebSocket.OPEN) {
        waitingForPong.add(socket);
        socket.ping();
      }
    }
  }, 15000);
  heartbeat.unref();

  function close() {
    clearInterval(heartbeat);
    sockets.close();
    for (const socket of sockets.clients) socket.terminate();
  }
  return { publish, broadcast, catchUp, matchIds, hasFans, close };
}
