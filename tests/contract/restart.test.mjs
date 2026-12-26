// Starts the built server twice against a temporary schema, as a redeploy would.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createTestSchema } from '../support/schema.mjs';

const connectionString = process.env.DATABASE_URL;

test('a restart keeps data and resumes the simulator', { skip: !connectionString && 'Set DATABASE_URL to run', timeout: 40000 }, async (t) => {
  const { schema, drop } = await createTestSchema(connectionString);
  let app;
  t.after(async () => {
    if (app?.exitCode === null) {
      app.kill('SIGKILL');
      await once(app, 'exit');
    }
    await drop();
  });
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  const base = `http://127.0.0.1:${port}`;
  const url = new URL(connectionString);
  url.searchParams.set('options', `-c search_path=${schema}`);

  async function start() {
    app = spawn(process.execPath, ['server/dist/index.js'], {
      cwd: new URL('../../', import.meta.url),
      env: { ...process.env, DATABASE_URL: url.href, PORT: String(port), GEMINI_API_KEY: '' },
      stdio: 'ignore',
    });
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await fetch(`${base}/api/health`).catch(() => null))?.ok) return;
      await delay(100);
    }
    assert.fail('Server did not become healthy');
  }
  const json = async (path, options) => (await fetch(`${base}${path}`, options)).json();
  const balls = async () => (await json('/api/matches/demo/balls?since=0')).balls;
  async function waitForBalls(count) {
    let current = await balls();
    while (current.length < count) {
      await delay(200);
      current = await balls();
    }
    return current;
  }

  await start();
  const { token } = await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, name: 'Restart', password: randomUUID() }),
  });
  const beforeRestart = await waitForBalls(2);
  const exited = once(app, 'exit');
  app.kill('SIGTERM');
  assert.equal(await Promise.race([exited.then(() => 'stopped'), delay(8000, 'still running', { ref: false })]), 'stopped');

  await start();
  const afterRestart = await waitForBalls(beforeRestart.length + 2);
  const facts = ({ commentary, ...ball }) => ball;
  assert.deepEqual(afterRestart.slice(0, beforeRestart.length).map(facts), beforeRestart.map(facts));
  assert.deepEqual(afterRestart.map(({ seq }) => seq), afterRestart.map((_, index) => index + 1));
  assert.ok(afterRestart.at(-1).score.runs >= beforeRestart.at(-1).score.runs);
  const session = await fetch(`${base}/api/matches/demo/predictions`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(session.status, 200);
});
