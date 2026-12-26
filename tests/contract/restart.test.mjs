// Starts the built server twice against a temporary schema, as a redeploy would.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createTestSchema } from '../support/schema.mjs';
import { freePort, startServer } from '../support/server.mjs';

const connectionString = process.env.DATABASE_URL;

test('a restart keeps data and resumes the simulator', { skip: !connectionString && 'Set DATABASE_URL to run', timeout: 40000 }, async (t) => {
  const { schema, drop } = await createTestSchema(connectionString);
  let app;
  t.after(async () => {
    await app?.stop('SIGKILL');
    await drop();
  });
  const options = { connectionString, schema, port: await freePort() };
  const json = async (path, init) => (await fetch(`${app.base}${path}`, init)).json();
  async function waitForBalls(count) {
    for (;;) {
      const { balls } = await json('/api/matches/demo/balls?since=0');
      if (balls.length >= count) return balls;
      await delay(200);
    }
  }

  app = await startServer(options);
  const { token } = await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, name: 'Restart', password: randomUUID() }),
  });
  const beforeRestart = await waitForBalls(2);
  assert.equal(await app.stop(), 'stopped');

  app = await startServer(options);
  const afterRestart = await waitForBalls(beforeRestart.length + 2);
  const facts = ({ commentary, ...ball }) => ball;
  assert.deepEqual(afterRestart.slice(0, beforeRestart.length).map(facts), beforeRestart.map(facts));
  assert.deepEqual(afterRestart.map(({ seq }) => seq), afterRestart.map((_, index) => index + 1));
  assert.ok(afterRestart.at(-1).score.runs >= beforeRestart.at(-1).score.runs);
  const session = await fetch(`${app.base}/api/matches/demo/predictions`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(session.status, 200);
});
