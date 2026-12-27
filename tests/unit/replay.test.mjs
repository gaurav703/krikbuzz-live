import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import WebSocket from 'ws';
import { createMatchHub } from '../../server/dist/realtime/hub.js';

test('commits during paged replay and out-of-order notifications stay contiguous', { timeout: 5000 }, async (t) => {
  const firstRead = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const rows = Array.from({ length: 262 }, (_, i) => ({ type: 'ball', seq: i + 1 }));
  let available = 258;
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM matches')) return { rows: [{ latest_seq: available }] };
      const [matchId, after, limit] = params;
      assert.equal(matchId, 'demo');
      assert.ok(limit > 0 && limit < 258);
      if (after === 0) {
        firstRead.resolve();
        await resume.promise;
      }
      return { rows: rows.slice(after, Math.min(after + limit, available)) };
    },
  };
  const server = createServer();
  const hub = createMatchHub(server, pool);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=0`);
  t.after(() => {
    socket.terminate();
    hub.close();
    server.close();
  });
  const received = [];
  const caughtUp = Promise.withResolvers();
  const done = Promise.withResolvers();
  socket.on('message', (data) => {
    const { type, seq } = JSON.parse(data);
    if (type !== 'ball') return;
    received.push(seq);
    if (seq === 260) caughtUp.resolve();
    if (seq === 262) done.resolve();
  });
  await firstRead.promise;
  available = 260;
  hub.publish('demo', rows[259]);
  hub.publish('demo', rows[258]);
  hub.publish('another', { type: 'ball', seq: 500 });
  resume.resolve();
  await caughtUp.promise;
  available = 262;
  hub.publish('demo', rows[261]);
  hub.publish('demo', rows[260]);
  await done.promise;
  assert.deepEqual(received, rows.map(({ seq }) => seq));
});
