// Runs the built server as a separate process, as a Railway replica would.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

export async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

export async function startServer({ connectionString, schema, port, env = {} }) {
  const url = new URL(connectionString);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const child = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: new URL('../../', import.meta.url),
    env: { ...process.env, GEMINI_API_KEY: '', REDIS_URL: '', ...env, DATABASE_URL: url.href, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const exited = once(child, 'exit');
  const app = {
    base: `http://127.0.0.1:${port}`,
    output: () => output,
    async stop(signal = 'SIGTERM') {
      child.kill(signal);
      const result = await Promise.race([exited.then(() => 'stopped'), delay(8000, 'still running', { ref: false })]);
      if (result !== 'stopped') child.kill('SIGKILL');
      return result;
    },
  };
  for (let attempt = 0; attempt < 80; attempt++) {
    if ((await fetch(`${app.base}/api/health`).catch(() => null))?.ok) return app;
    await delay(100);
  }
  await app.stop('SIGKILL');
  assert.fail(`Server did not become healthy:\n${output}`);
}
