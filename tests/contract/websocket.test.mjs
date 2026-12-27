import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket from 'ws';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const url = new URL('/ws', base);
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

test('rejects invalid cursors and unknown match rooms', { timeout: 10000 }, async () => {
  for (const query of ['since=0', 'matchId=missing', 'matchId=demo&since=-1', 'matchId=demo&since=0&since=1']) {
    const socket = new WebSocket(`${url}?${query}`);
    const [code] = await once(socket, 'close');
    assert.equal(code, 1008);
  }
});

test('WebSocket replay matches HTTP history and then continues live', { timeout: 75000 }, async (t) => {
  const { matches } = await (await fetch(`${base}/api/matches`)).json();
  const { latestSeq } = matches.find(({ id }) => id === 'demo');
  const cursor = Math.max(0, latestSeq - 3);
  const socket = new WebSocket(`${url}?matchId=demo&since=${cursor}`);
  t.after(() => socket.terminate());
  const balls = [];
  await new Promise((resolve, reject) => {
    socket.on('error', reject);
    socket.on('close', () => reject(new Error('Closed during replay')));
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type !== 'ball') return;
      balls.push(message);
      if (message.seq >= latestSeq + 1) resolve();
    });
  });
  const { balls: stored } = await (await fetch(`${base}/api/matches/demo/balls?since=${cursor}`)).json();
  const facts = ({ commentary, ...ball }) => ball;
  assert.deepEqual(balls.map(facts), stored.slice(0, balls.length).map(facts));
  assert.deepEqual(balls.map(({ seq }) => seq), Array.from({ length: balls.length }, (_, i) => cursor + i + 1));
});
