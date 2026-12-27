// Confirms that two replicas behind one address share balls and replay:
//   TEST_BASE_URL=https://example.up.railway.app npm run test:replicas
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const url = new URL('/ws', base);
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
const sockets = new Set();

async function connect(since) {
  url.search = new URLSearchParams({ matchId: 'demo', since: String(since) });
  const socket = new WebSocket(url);
  sockets.add(socket);
  const fan = { socket, start: since, seqs: [], problems: [] };
  socket.on('message', (data) => {
    const { type, seq } = JSON.parse(data);
    if (type !== 'ball') return;
    if (seq !== (fan.seqs.at(-1) ?? since) + 1) fan.problems.push(seq);
    fan.seqs.push(seq);
  });
  const [response] = await once(socket, 'upgrade');
  fan.replica = response.headers['x-replica'];
  return fan;
}
// Allows for the one-minute break after a match.
async function until(check, description) {
  const deadline = Date.now() + 80000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await delay(25);
  }
}
// The load balancer picks the replica, so keep connecting until it picks the one we need.
async function connectWhere(accept, since) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const fan = await connect(since);
    if (accept(fan.replica)) return fan;
    fan.socket.terminate();
    sockets.delete(fan.socket);
  }
  throw new Error('Reached only one replica in 40 connections. Check that two replicas are running.');
}

try {
  const { matches } = await (await fetch(new URL('/api/matches', base))).json();
  const { latestSeq } = matches.find(({ id }) => id === 'demo');
  const first = await connect(latestSeq);
  const second = await connectWhere((replica) => replica !== first.replica, latestSeq);
  await until(() => Math.min(first.seqs.length, second.seqs.length) >= 3, 'three balls on both replicas');
  first.socket.terminate();
  const cursor = first.seqs.at(-1);
  await until(() => second.seqs.at(-1) >= cursor + 2, 'missed balls');
  const returned = await connectWhere((replica) => replica === second.replica, cursor);
  await until(() => returned.seqs.length >= 4, 'replay on the other replica');
  assert.deepEqual([first, second, returned].flatMap(({ problems }) => problems), []);
  console.log(`Replicas ${first.replica} and ${second.replica} delivered the same sequence. A fan moved between them with no gaps or duplicates.`);
} finally {
  for (const socket of sockets) socket.terminate();
}
