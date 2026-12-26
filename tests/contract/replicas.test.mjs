// Runs two server processes on one temporary schema, like two Railway replicas.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { fakeGemini, reply } from '../support/fake-gemini.mjs';
import { createTestSchema } from '../support/schema.mjs';
import { freePort, startServer } from '../support/server.mjs';

const connectionString = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const leading = (app) => app.output().includes('This replica is running the simulator.');

async function until(check, description, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await delay(25);
  }
}

async function cluster(t, env) {
  const { pool, schema, drop } = await createTestSchema(connectionString);
  const gemini = fakeGemini(() => reply({ verdict: 'allow', reaction: 'Superb!' }));
  gemini.listen(0, '127.0.0.1');
  await once(gemini, 'listening');
  const apps = [];
  const fans = [];
  t.after(async () => {
    for (const fan of fans) fan.socket.terminate();
    await Promise.all(apps.map((app) => app.stop('SIGKILL')));
    gemini.close();
    await drop();
  });
  const settings = { REDIS_CHANNEL: `test:${schema}`, GEMINI_API_KEY: 'fake', GEMINI_API_URL: `http://127.0.0.1:${gemini.address().port}`, ...env };
  for (let index = 0; index < 2; index++) apps.push(await startServer({ connectionString, schema, port: await freePort(), env: settings }));
  await until(() => apps.some(leading), 'a leader');

  async function join(app, since) {
    const socket = new WebSocket(`${app.base.replace('http', 'ws')}/ws?matchId=demo&since=${since}`);
    const fan = { socket, seqs: [], messages: [], cursor: () => fan.seqs.at(-1) ?? since };
    fans.push(fan);
    socket.on('error', () => {});
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'ball') {
        assert.equal(message.seq, fan.cursor() + 1, 'Gap or duplicate');
        fan.seqs.push(message.seq);
      } else fan.messages.push(message);
    });
    const [response] = await once(socket, 'upgrade');
    fan.replica = response.headers['x-replica'];
    return fan;
  }
  return { pool, apps, join };
}

const skipRedis = (!connectionString && 'Set DATABASE_URL to run') || (!redisUrl && 'Set REDIS_URL to run');
test('replicas share balls and chat, and a crashed leader is replaced', { skip: skipRedis, timeout: 60000 }, async (t) => {
  const { pool, apps, join } = await cluster(t, { REDIS_URL: redisUrl });
  const leader = apps.find(leading);
  const standby = apps.find((app) => app !== leader);
  assert.equal(leading(standby), false, 'Only one replica may lead');
  await until(() => apps.every((app) => app.output().includes('Redis fan-out is ready.')), 'Redis');

  const [onLeader, onStandby] = [await join(leader, 0), await join(standby, 0)];
  assert.notEqual(onLeader.replica, onStandby.replica);
  await until(() => onLeader.seqs.length >= 3 && onStandby.seqs.length >= 3, 'balls on both replicas');

  // The standby must get balls through Redis, not from the slower PostgreSQL check.
  const next = onLeader.cursor() + 1;
  await until(() => onLeader.cursor() >= next, 'the next ball');
  await until(() => onStandby.cursor() >= next, 'the same ball on the standby', 500);

  const signup = await (await fetch(`${standby.base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, name: 'Replica fan', password: randomUUID() }),
  })).json();
  const posted = await fetch(`${standby.base}/api/matches/demo/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signup.token}` },
    body: JSON.stringify({ text: 'Hello from the other replica' }),
  });
  assert.equal(posted.status, 201);
  const hasChat = (fan) => fan.messages.filter(({ type }) => type === 'chat').length;
  await until(() => hasChat(onLeader) && hasChat(onStandby), 'chat on both replicas', 1000);
  await until(() => [onLeader, onStandby].every((fan) => fan.messages.some(({ type }) => type === 'commentary')), 'commentary on both replicas');

  // A fan drops off the leader, misses balls and returns through the standby.
  onLeader.socket.terminate();
  const missedFrom = onLeader.cursor();
  await until(() => onStandby.cursor() >= missedFrom + 2, 'missed balls');
  const returned = await join(standby, missedFrom);
  await until(() => returned.cursor() >= missedFrom + 3, 'replay on the other replica');

  await leader.stop('SIGKILL');
  const stoppedAt = onStandby.cursor();
  await until(() => leading(standby), 'a new leader', 6000);
  await until(() => onStandby.cursor() >= stoppedAt + 3 && returned.cursor() >= stoppedAt + 3, 'balls from the new leader');
  assert.deepEqual([hasChat(onLeader), hasChat(onStandby)], [1, 1]);

  const { rows } = await pool.query('SELECT seq, created_at AS at FROM deliveries ORDER BY seq');
  assert.deepEqual(rows.map(({ seq }) => seq), rows.map((_, index) => index + 1));
  for (const [index, row] of rows.entries()) if (index) assert.ok(row.at - rows[index - 1].at >= 1990, 'Two simulators bowled at once');
});

test('replicas catch up from PostgreSQL while Redis is down', { skip: !connectionString && 'Set DATABASE_URL to run', timeout: 40000 }, async (t) => {
  const { apps, join } = await cluster(t, { REDIS_URL: `redis://127.0.0.1:${await freePort()}` });
  const standby = apps.find((app) => !leading(app));
  const fan = await join(standby, 0);
  await until(() => fan.seqs.length >= 4, 'balls without Redis');
  assert.match(standby.output(), /Redis is unavailable/);
});
