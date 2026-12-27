import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const clientCount = 50;
const reconnectCount = 5;
const failures = [];
const fans = [];
const latencies = [];
let replayed = 0;

async function latestSeq() {
  const response = await fetch(new URL('/api/matches', base), { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  const demo = (await response.json()).matches.find((match) => match.id === 'demo');
  return demo.latestSeq;
}

function connect(fan, replayThrough = fan.cursor) {
  const url = new URL('/ws', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = new URLSearchParams({ matchId: 'demo', since: String(fan.cursor) });
  const socket = new WebSocket(url);
  fan.socket = socket;
  socket.on('error', (error) => failures.push(error.message));
  socket.on('close', () => {
    if (fan.socket === socket) failures.push('Unexpected socket closure');
  });
  socket.on('message', (message) => {
    if (fan.socket !== socket) return;
    const received = Date.now();
    const ball = JSON.parse(message);
    if (ball.type !== 'ball') return;
    if (ball.seq !== fan.cursor + 1) failures.push(`Expected ${fan.cursor + 1}, received ${ball.seq}`);
    fan.cursor = ball.seq;
    if (ball.seq <= replayThrough) replayed++;
    else latencies.push(received - Date.parse(ball.createdAt));
  });
}

function disconnect(fan) {
  const socket = fan.socket;
  fan.socket = undefined;
  socket?.terminate();
}

// Allows for the one-minute break after a match.
async function waitUntil(check, description) {
  const deadline = Date.now() + 85000;
  while (!check()) {
    if (failures.length) throw new Error(failures[0]);
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${description}`);
    await delay(20);
  }
}

try {
  const start = await latestSeq();
  for (let index = 0; index < clientCount; index++) {
    const fan = { cursor: start };
    fans.push(fan);
    connect(fan);
  }
  await waitUntil(() => fans.every((fan) => fan.socket.readyState === WebSocket.OPEN), 'all connections');
  const firstTarget = await latestSeq() + 3;
  await waitUntil(() => fans.every((fan) => fan.cursor >= firstTarget), 'three live balls per client');
  const offline = fans.slice(0, reconnectCount);
  const online = fans.slice(reconnectCount);
  offline.forEach(disconnect);
  const target = Math.max(...offline.map((fan) => fan.cursor)) + 3;
  await waitUntil(() => online.every((fan) => fan.cursor >= target), 'three missed balls per offline client');
  const through = await latestSeq();
  const expectedReplay = offline.reduce((sum, fan) => sum + through - fan.cursor, 0);
  for (const fan of offline) connect(fan, through);
  await waitUntil(() => fans.every((fan) => fan.cursor >= through + 2), 'replay and two more live deliveries');
  assert.deepEqual(failures, []);
  assert.equal(replayed, expectedReplay);
  const maxLatency = Math.max(...latencies);
  console.log(`${clientCount} clients, ${latencies.length} live messages, ${replayed} ordered replay messages across ${reconnectCount} reconnects, zero gaps or duplicates. Maximum live latency: ${maxLatency} ms.`);
  assert.ok(Math.min(...latencies) >= 0, 'Check clock synchronization between the client and server');
  assert.ok(maxLatency < 1000, 'Live delivery took at least one second');
} finally {
  fans.forEach(disconnect);
}
