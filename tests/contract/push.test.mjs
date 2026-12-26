// Runs the real push routes and worker with a recorded sender instead of a push service.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import { simulateDemoBall } from '../../server/dist/cricket/simulator.js';
import { startPushWorker } from '../../server/dist/jobs/push.js';
import { pushRoutes, validEndpoint } from '../../server/dist/routes/push.js';
import { createTestSchema } from '../support/schema.mjs';

const connectionString = process.env.DATABASE_URL;
const skip = !connectionString && 'Set DATABASE_URL to run';
const path = '/api/matches/demo/push-subscriptions';
let database;
let pool;
let server;
let base;

before(async () => {
  if (skip) return;
  database = await createTestSchema(connectionString);
  pool = database.pool;
  const app = express();
  app.use(express.json());
  app.use('/api', pushRoutes(pool, 'public-key'));
  app.use('/off', pushRoutes(pool, null));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.closeAllConnections();
  server?.close();
  await database?.drop();
});

const send = (method, url, body) => fetch(`${base}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const subscription = (endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`) => ({
  endpoint, keys: { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(16).toString('base64url') },
});
const wicket = () => simulateDemoBall(pool, { manual: true, outcome: { kind: 'wicket' } });
const count = async (table) => (await pool.query(`SELECT count(*)::integer AS count FROM ${table}`)).rows[0].count;

test('only real push services are accepted', () => {
  for (const good of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-pn1p.notify.windows.com/w/?token=x']) assert.ok(validEndpoint(good), good);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8080/x', 'https://a@fcm.googleapis.com/x', 'nope', null]) assert.equal(validEndpoint(bad), false, String(bad));
});

test('subscriptions are validated, saved once and removed', { skip }, async () => {
  assert.deepEqual(await (await fetch(`${base}/api/push/key`)).json(), { publicKey: 'public-key' });
  assert.deepEqual(await (await fetch(`${base}/off/push/key`)).json(), { publicKey: null });
  const valid = subscription();
  assert.equal((await send('POST', '/off/matches/demo/push-subscriptions', valid)).status, 503);
  assert.equal((await send('POST', path, { ...valid, endpoint: 'https://internal.test/' })).status, 400);
  assert.equal((await send('POST', path, { ...valid, keys: { ...valid.keys, auth: 'short' } })).status, 400);
  assert.equal((await send('POST', '/api/matches/missing/push-subscriptions', valid)).status, 404);
  assert.equal((await send('POST', path, valid)).status, 204);
  assert.equal((await send('POST', path, valid)).status, 204);
  assert.equal(await count('push_subscriptions'), 1);
  assert.equal((await send('DELETE', path, { endpoint: valid.endpoint })).status, 204);
  assert.equal(await count('push_subscriptions'), 0);
});

test('each subscriber gets one alert per wicket and expired ones are removed', { skip, timeout: 20000 }, async (t) => {
  await pool.query('DELETE FROM jobs');
  const [good, flaky, gone] = [subscription(), subscription(), subscription()];
  for (const item of [good, flaky, gone]) assert.equal((await send('POST', path, item)).status, 204);
  const attempts = [];
  const delivered = [];
  async function deliver({ endpoint }, payload) {
    attempts.push(endpoint);
    if (endpoint === gone.endpoint) throw Object.assign(new Error('gone'), { statusCode: 410 });
    if (endpoint === flaky.endpoint && attempts.filter((item) => item === endpoint).length === 1) throw Object.assign(new Error('busy'), { statusCode: 503 });
    delivered.push({ endpoint, ...JSON.parse(payload) });
  }
  const { ball } = await wicket();
  await simulateDemoBall(pool, { manual: true, outcome: { kind: 'runs', batRuns: 4 } });
  // Two workers stand in for two replicas.
  const stops = [0, 1].map(() => startPushWorker({ pool, send: deliver }));
  t.after(() => Promise.all(stops.map((stop) => stop())));
  const drained = async () => { while ((await pool.query("SELECT 1 FROM jobs WHERE kind IN ('wicket', 'push')")).rowCount) await delay(50); };
  await drained();
  assert.deepEqual(delivered.map(({ endpoint }) => endpoint).sort(), [good.endpoint, flaky.endpoint].sort());
  assert.equal(delivered[0].seq, ball.seq);
  assert.equal(delivered[0].title, `Wicket! ${ball.batter} is out`);
  assert.equal(delivered[0].body, `Mumbai Meteors 0/1 after 0.1 overs. Bowler: ${ball.bowler}.`);
  assert.equal(await count('push_subscriptions'), 2);

  await Promise.all(stops.map((stop) => stop()));
  const old = await wicket();
  await pool.query("UPDATE deliveries SET created_at = now() - interval '2 minutes' WHERE seq = $1", [old.ball.seq]);
  stops.push(startPushWorker({ pool, send: deliver }));
  await drained();
  assert.equal(delivered.some(({ seq }) => seq === old.ball.seq), false, 'Sent an alert for an old wicket');
});
