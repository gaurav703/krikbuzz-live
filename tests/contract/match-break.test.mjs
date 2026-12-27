// Runs two built servers on a temporary schema and checks what happens after a match.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { hashPassword } from '../../server/dist/auth/password.js';
import { simulateDemoBall } from '../../server/dist/cricket/simulator.js';
import { createTestSchema } from '../support/schema.mjs';
import { freePort, startServer } from '../support/server.mjs';

const connectionString = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
// Longer than the three quiet seconds before the first countdown message.
const breakSeconds = 8;

async function until(check, description, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (!await check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await delay(25);
  }
}

const skip = (!connectionString && 'Set DATABASE_URL to run') || (!redisUrl && 'Set REDIS_URL to run');
test('a finished match rests, then restarts for a visitor or the admin', { skip, timeout: 120000 }, async (t) => {
  const { pool, schema, drop } = await createTestSchema(connectionString);
  const apps = [];
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await Promise.all(apps.map((app) => app.stop('SIGKILL')));
    await drop();
  });
  const env = { REDIS_URL: redisUrl, REDIS_CHANNEL: `test:${schema}`, MATCH_BREAK_SECONDS: String(breakSeconds) };
  for (let index = 0; index < 2; index++) apps.push(await startServer({ connectionString, schema, port: await freePort(), env }));
  const leading = (app) => app.output().includes('This replica is running the simulator.');
  await until(() => apps.some(leading), 'a leader');
  await until(() => apps.every((app) => app.output().includes('Redis fan-out is ready.')), 'Redis');
  const leader = apps.find(leading);
  const standby = apps.find((app) => app !== leader);

  const state = async () => (await pool.query('SELECT m.latest_seq AS seq, m.last_delivery_at AS at, i.number AS innings, i.completed FROM matches m JOIN innings i ON i.match_id = m.id ORDER BY i.number DESC LIMIT 1')).rows[0];
  const setMode = (mode) => pool.query('UPDATE matches SET bowling_mode = $1, manual_since = clock_timestamp()', [mode]);
  // Bowls to the end of the second innings without the simulator joining in.
  async function finishMatch(mode) {
    await setMode('manual');
    let ball;
    do ({ ball } = await simulateDemoBall(pool, { manual: true, outcome: { kind: 'runs', batRuns: 1 } })); while (!ball.score.completed || ball.score.inningsInMatch !== 2);
    await setMode(mode);
    return state();
  }
  async function join(app, since) {
    const socket = new WebSocket(`${app.base.replace('http', 'ws')}/ws?matchId=demo&since=${since}`);
    sockets.push(socket);
    const fan = { socket, balls: [], waits: [] };
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'heartbeat') fan.waits.push(message.nextMatchIn);
      if (message.type !== 'ball') return;
      assert.equal(message.seq, (fan.balls.at(-1)?.seq ?? since) + 1, 'Gap or duplicate');
      fan.balls.push(message);
    });
    await once(socket, 'open');
    return fan;
  }

  // Nobody is watching, so the match stays on its result.
  let end = await finishMatch('automatic');
  assert.equal(end.innings, 2);
  await delay((breakSeconds + 3) * 1000);
  assert.equal((await state()).seq, end.seq, 'A match started with nobody watching');

  // Reading the API on the replica that isn't bowling is enough to restart it.
  await fetch(`${standby.base}/api/matches/demo/balls?since=0`);
  await until(async () => (await state()).seq > end.seq, 'a visit to start the next match', 4000);
  assert.equal((await state()).innings, 3);

  // A fan on the other replica sees the countdown, then the first ball after the full break.
  const fan = await join(standby, (await state()).seq);
  end = await finishMatch('automatic');
  await until(() => fan.balls.some(({ seq }) => seq === end.seq + 1), 'the next match');
  const waits = fan.waits.filter((wait) => wait !== undefined);
  assert.ok(waits.length && waits.every((wait) => Number.isInteger(wait) && wait >= 0 && wait <= breakSeconds), `Countdown was ${waits}`);
  const first = fan.balls.find(({ seq }) => seq === end.seq + 1);
  assert.deepEqual([first.score.innings, first.score.inningsInMatch, first.over], [end.innings + 1, 1, 1]);
  const rested = Date.parse(first.createdAt) - end.at.getTime();
  assert.ok(rested >= breakSeconds * 1000 && rested < (breakSeconds + 2) * 1000, `The break lasted ${rested} ms`);

  // In manual mode it waits for the admin, who can also start it early.
  const password = randomUUID();
  await pool.query("INSERT INTO users (email, name, password_hash, role) VALUES ('admin@example.test', 'Admin', $1, 'admin')", [await hashPassword(password)]);
  const login = await fetch(`${leader.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.test', password }) });
  const { token } = await login.json();
  end = await finishMatch('manual');
  await delay((breakSeconds + 2) * 1000);
  assert.equal((await state()).seq, end.seq, 'A manual match started by itself');
  assert.equal(fan.waits.at(-1), null);
  const started = await fetch(`${standby.base}/api/matches/demo/simulate`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(started.status, 200);
  assert.equal((await started.json()).ball.score.innings, end.innings + 1);

  // An idle manual match returns to automatic, but still waits for someone to watch.
  fan.socket.terminate();
  end = await finishMatch('manual');
  await delay(13000);
  await pool.query("UPDATE matches SET manual_since = now() - interval '11 minutes', last_delivery_at = now() - interval '11 minutes'");
  await until(async () => (await pool.query('SELECT bowling_mode AS mode FROM matches')).rows[0].mode === 'automatic', 'automatic mode');
  await delay(2000);
  assert.equal((await state()).seq, end.seq);
  await join(leader, end.seq);
  await until(async () => (await state()).seq > end.seq, 'the match to start for a new fan', 4000);
});
