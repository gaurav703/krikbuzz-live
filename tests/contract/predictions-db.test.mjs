// Drives the simulator and prediction code directly in a temporary schema, so
// outcomes are deterministic and the running demo is untouched.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { simulateDemoBall } from '../../server/dist/cricket/simulator.js';
import { readLeaderboard, readPredictions, settleOver, submitPrediction } from '../../server/dist/db/predictions.js';

const connectionString = process.env.DATABASE_URL;
const skip = !connectionString && 'Set DATABASE_URL to run';
const schema = `test_${randomUUID().replaceAll('-', '')}`;
const runs = (batRuns) => ({ kind: 'runs', batRuns });
let setup;
let pool;

before(async () => {
  if (skip) return;
  setup = new pg.Pool({ connectionString, max: 1 });
  await setup.query(`CREATE SCHEMA ${schema}`);
  pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
  const directory = new URL('../../db/migrations/', import.meta.url);
  for (const name of (await readdir(directory)).sort()) await pool.query(await readFile(new URL(name, directory), 'utf8'));
});

after(async () => {
  if (skip) return;
  await pool?.end();
  await setup.query(`DROP SCHEMA ${schema} CASCADE`);
  await setup.end();
});

beforeEach(async () => {
  if (skip) return;
  await pool.query('TRUNCATE predictions, deliveries, innings, users CASCADE');
  await pool.query('UPDATE matches SET latest_seq = 0, last_delivery_at = NULL');
});

async function fan(name) {
  const { rows } = await pool.query("INSERT INTO users (email, name, password_hash) VALUES ($1, $2, 'x') RETURNING id", [`${randomUUID()}@example.test`, name]);
  return rows[0].id;
}
const predict = (userId, over, bucket, innings = 1) => submitPrediction(pool, { userId, matchId: 'demo', innings, over, bucket });
async function bowl(...outcomes) {
  let result;
  for (const outcome of outcomes) result = await simulateDemoBall(pool, { manual: true, outcome });
  return result;
}

test('scores an over once, including extras', { skip }, async () => {
  const [exact, near, wrong] = [await fan('Exact'), await fan('Near'), await fan('Wrong')];
  assert.equal(await predict(exact, 1, '11+'), 'accepted');
  assert.equal(await predict(near, 1, '6-10'), 'accepted');
  assert.equal(await predict(wrong, 1, '0-5'), 'accepted');
  // Ten off the bat and one wide make 11.
  assert.equal((await bowl(runs(4), runs(6), { kind: 'wide' }, runs(0), runs(0), runs(0))).settled, false);
  assert.equal((await bowl(runs(0))).settled, true);
  const table = async () => (await readLeaderboard(pool, 'demo')).map(({ rank, name, points }) => [rank, name, points]);
  const expected = [[1, 'Exact', 10], [2, 'Near', 3], [3, 'Wrong', 0]];
  assert.deepEqual(await table(), expected);
  const client = await pool.connect();
  try {
    assert.equal(await settleOver(client, 'demo', 1, 1, false), false);
  } finally {
    client.release();
  }
  assert.deepEqual(await table(), expected);
});

test('a wide locks the over and simultaneous duplicates store one prediction', { skip }, async () => {
  const id = await fan('Fan');
  const results = await Promise.all(Array.from({ length: 5 }, () => predict(id, 1, '0-5')));
  assert.deepEqual(results.sort(), ['accepted', 'duplicate', 'duplicate', 'duplicate', 'duplicate']);
  await bowl({ kind: 'wide' });
  assert.equal(await predict(await fan('Late'), 1, '0-5'), 'locked');
  assert.equal(await predict(id, 2, '0-5'), 'accepted');
});

test('a prediction waiting on the first ball of its over is rejected', { skip }, async () => {
  const id = await fan('Racer');
  await bowl(...Array(6).fill(runs(1)));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT 1 FROM matches WHERE id = 'demo' FOR UPDATE");
    const pending = predict(id, 2, '0-5');
    assert.equal(await Promise.race([pending, delay(200, 'waiting')]), 'waiting');
    await client.query(`INSERT INTO deliveries (match_id, seq, innings, over_number, batter, bowler, bat_runs, extras, legal, wicket)
      VALUES ('demo', 7, 1, 2, 'a', 'b', 0, 0, true, false)`);
    await client.query('COMMIT');
    assert.equal(await pending, 'locked');
  } finally {
    client.release();
  }
  assert.deepEqual(await readPredictions(pool, 'demo', id), []);
});

test('an innings ending mid-over scores that over and voids unbowled overs', { skip }, async () => {
  const id = await fan('Fan');
  await bowl(...Array(6).fill(runs(0)));
  assert.equal(await predict(id, 2, '0-5'), 'accepted');
  assert.equal(await predict(id, 3, '0-5'), 'accepted');
  assert.equal(await predict(id, 1, '6-10', 2), 'accepted');
  const last = await bowl(...Array(4).fill({ kind: 'wicket' }));
  assert.equal(last.ball.score.completed, false);
  await pool.query('UPDATE innings SET wickets = 9');
  const end = await bowl({ kind: 'wicket' });
  assert.equal(end.ball.score.completed, true);
  assert.equal(end.settled, true);
  assert.deepEqual(await readPredictions(pool, 'demo', id), [
    { innings: 2, over: 1, bucket: '6-10', points: null, voided: false },
    { innings: 1, over: 3, bucket: '0-5', points: null, voided: true },
    { innings: 1, over: 2, bucket: '0-5', points: 10, voided: false },
  ]);
});
