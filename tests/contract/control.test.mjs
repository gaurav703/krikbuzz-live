// Runs two built servers on a temporary schema and controls the match as an admin.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { hashPassword } from '../../server/dist/auth/password.js';
import { createTestSchema } from '../support/schema.mjs';
import { freePort, startServer } from '../support/server.mjs';

const connectionString = process.env.DATABASE_URL;
const skip = !connectionString && 'Set DATABASE_URL to run';

async function until(check, description, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await delay(25);
  }
}

test('an admin sets the pace, bowls chosen balls and cannot predict', { skip, timeout: 60000 }, async (t) => {
  const { pool, schema, drop } = await createTestSchema(connectionString);
  const apps = [];
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await Promise.all(apps.map((app) => app.stop('SIGKILL')));
    await drop();
  });
  const env = { REDIS_URL: process.env.REDIS_URL ?? '', REDIS_CHANNEL: `test:${schema}` };
  for (let index = 0; index < 2; index++) apps.push(await startServer({ connectionString, schema, port: await freePort(), env }));
  const [one, two] = apps;

  async function call(app, method, path, token, body) {
    const response = await fetch(`${app.base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  }
  async function join(app) {
    const { matches } = await call(app, 'GET', '/matches');
    const socket = new WebSocket(`${app.base.replace('http', 'ws')}/ws?matchId=demo&since=${matches[0].latestSeq}`);
    sockets.push(socket);
    const fan = { balls: [], heartbeats: 0, control: undefined };
    let cursor = matches[0].latestSeq;
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'heartbeat') { fan.heartbeats++; assert.equal(message.latestSeq, cursor); }
      if (message.type === 'control') fan.control = message.control;
      if (message.type !== 'ball') return;
      assert.equal(message.seq, ++cursor, 'Gap or duplicate');
      fan.balls.push(message);
    });
    await once(socket, 'open');
    return fan;
  }

  const password = randomUUID();
  await pool.query("INSERT INTO users (email, name, password_hash, role) VALUES ('admin@example.test', 'Admin', $1, 'admin')", [await hashPassword(password)]);
  const { token } = await call(one, 'POST', '/auth/login', null, { email: 'admin@example.test', password });
  const fanToken = (await call(one, 'POST', '/auth/signup', null, { email: 'fan@example.test', name: 'Fan', password })).token;

  for (const [method, body] of [['GET'], ['PATCH', { mode: 'manual' }]]) {
    assert.equal((await call(one, method, '/matches/demo/control', null, body)).status, 401);
    assert.equal((await call(one, method, '/matches/demo/control', fanToken, body)).status, 403);
    assert.equal((await call(one, method, '/matches/missing/control', token, body)).status, 404);
  }
  assert.deepEqual((await call(one, 'GET', '/matches/demo/control', token)).control, { mode: 'automatic', intervalSeconds: 2 });
  for (const body of [{}, { mode: 'off' }, { intervalSeconds: 1 }, { intervalSeconds: '5' }, { mode: 'manual', intervalSeconds: 0 }]) {
    assert.equal((await call(one, 'PATCH', '/matches/demo/control', token, body)).status, 400, JSON.stringify(body));
  }
  for (const outcome of ['5', 4, 'six', null]) assert.equal((await call(one, 'POST', '/matches/demo/simulate', token, { outcome })).status, 400);
  assert.equal((await call(one, 'POST', '/matches/demo/simulate', fanToken, { outcome: '6' })).status, 403);
  const innings = (await call(one, 'GET', '/matches')).matches[0].score.innings;
  assert.equal((await call(one, 'POST', '/matches/demo/predictions', token, { innings: innings + 1, over: 1, bucket: '0-5' })).status, 403);
  assert.equal((await call(one, 'POST', '/matches/demo/predictions', fanToken, { innings: innings + 1, over: 1, bucket: '0-5' })).status, 201);

  // Manual mode: no automatic balls on either replica, but fans keep getting heartbeats.
  const fans = [await join(one), await join(two)];
  assert.deepEqual((await call(two, 'PATCH', '/matches/demo/control', token, { mode: 'manual' })).control, { mode: 'manual', intervalSeconds: 2 });
  await until(() => fans.every((fan) => fan.balls.length >= 0 && (fan.control || !env.REDIS_URL)), 'the new mode on both replicas');
  await delay(500);
  const counts = fans.map((fan) => fan.balls.length);
  const heartbeats = fans.map((fan) => fan.heartbeats);
  await delay(6000);
  assert.deepEqual(fans.map((fan) => fan.balls.length), counts, 'A ball was bowled in manual mode');
  assert.ok(fans.every((fan, index) => fan.heartbeats >= heartbeats[index] + 2), 'Quiet fans need heartbeats');

  await pool.query('UPDATE innings SET free_hit = false');
  const facts = ({ batRuns, extras, extraType, wicket }) => ({ batRuns, extras, extraType, wicket });
  const plain = { batRuns: 0, extras: 0, extraType: null, wicket: false };
  for (const [outcome, expected] of [['0', plain], ['3', { ...plain, batRuns: 3 }], ['6', { ...plain, batRuns: 6 }], ['wide', { ...plain, extras: 1, extraType: 'wide' }], ['wicket', { ...plain, wicket: true }]]) {
    const { status, ball } = await call(two, 'POST', '/matches/demo/simulate', token, { outcome });
    assert.equal(status, 200);
    assert.deepEqual(facts(ball), expected, outcome);
    await until(() => fans.every((fan) => fan.balls.at(-1)?.seq === ball.seq), 'the chosen ball on both replicas');
  }
  await pool.query('UPDATE innings SET free_hit = true, completed = false WHERE number = (SELECT max(number) FROM innings)');
  assert.equal((await call(one, 'POST', '/matches/demo/simulate', token, { outcome: 'wicket' })).ball.wicket, false, 'No wicket on a free hit');
  assert.equal((await call(one, 'POST', '/matches/demo/simulate', token)).status, 200, 'A random ball needs no body');

  // Automatic again, at a slower pace.
  await call(one, 'PATCH', '/matches/demo/control', token, { mode: 'automatic', intervalSeconds: 3 });
  const from = fans[0].balls.length;
  await until(() => fans[0].balls.length >= from + 4, 'slower automatic balls', 15000);
  const times = fans[0].balls.slice(from + 1, from + 4).map(({ createdAt }) => Date.parse(createdAt));
  for (const gap of [times[1] - times[0], times[2] - times[1]]) assert.ok(gap >= 2990 && gap < 3600, `Balls were ${gap} ms apart`);

  // A forgotten manual match goes back to automatic after ten idle minutes.
  await call(one, 'PATCH', '/matches/demo/control', token, { mode: 'manual' });
  await until(() => fans[0].control?.mode === 'manual' || !env.REDIS_URL, 'manual mode');
  await pool.query("UPDATE matches SET manual_since = now() - interval '11 minutes', last_delivery_at = now() - interval '11 minutes'");
  const idle = fans[0].balls.length;
  await until(() => fans[0].balls.length > idle, 'the match to resume');
  assert.deepEqual((await call(two, 'GET', '/matches/demo/control', token)).control, { mode: 'automatic', intervalSeconds: 3 });
  await until(() => fans.every((fan) => fan.control?.mode === 'automatic') || !env.REDIS_URL, 'both replicas to hear about it');
});
