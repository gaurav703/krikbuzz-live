import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import WebSocket from 'ws';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const path = '/api/matches/demo/predictions';

function request(path, { token, body } = {}) {
  return fetch(`${base}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
}

async function signup() {
  const response = await request('/api/auth/signup', {
    body: { email: `phase4-${randomUUID()}@example.test`, name: 'Phase 4 test', password: randomUUID() },
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function currentInnings() {
  const { matches } = await (await request('/api/matches')).json();
  return matches.find(({ id }) => id === 'demo').score.innings;
}

test('predictions require a session and valid fields', async () => {
  const { token } = await signup();
  const innings = await currentInnings();
  const valid = { innings: innings + 1, over: 1, bucket: '0-5' };
  assert.equal((await request(path, { body: valid })).status, 401);
  assert.equal((await request(path)).status, 401);
  for (const change of [{ bucket: '0–5' }, { bucket: undefined }, { over: 0 }, { over: 6 }, { over: '1' }, { innings: 1.5 }, { innings: innings + 50 }]) {
    assert.equal((await request(path, { token, body: { ...valid, ...change } })).status, 400, JSON.stringify(change));
  }
  assert.equal((await request('/api/matches/missing/predictions', { token, body: valid })).status, 404);
  assert.equal((await request('/api/matches/missing/leaderboard')).status, 404);
});

test('an early prediction settles, updates connected fans and rejects repeats', { timeout: 150000 }, async (t) => {
  const { token, user } = await signup();
  const url = new URL('/ws', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const { matches } = await (await request('/api/matches')).json();
  const socket = new WebSocket(`${url}?matchId=demo&since=${matches.find(({ id }) => id === 'demo').latestSeq}`);
  t.after(() => socket.terminate());

  let target;
  let submitted;
  const update = await new Promise((resolve, reject) => {
    socket.on('error', reject);
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'ball' && !target) {
        const rollover = message.score.completed || message.over === 5;
        target = { innings: message.innings + Number(rollover), over: rollover ? 1 : message.over + 1, bucket: '6-10' };
        submitted = request(path, { token, body: target });
        submitted.catch(reject);
      }
      const settledTarget = target && (message.innings > target.innings || (message.innings === target.innings && message.over >= target.over));
      if (message.type === 'leaderboard' && settledTarget) resolve(message);
    });
  });
  assert.equal((await submitted).status, 201);
  assert.ok(Array.isArray(update.leaderboard));

  const repeat = await request(path, { token, body: target });
  assert.equal(repeat.status, 409);
  assert.equal((await repeat.json()).code, 'locked');
  const { predictions } = await (await request(path, { token })).json();
  assert.equal(predictions.length, 1);
  assert.ok(predictions[0].voided || [3, 10].includes(predictions[0].points));
  const { leaderboard } = await (await request('/api/matches/demo/leaderboard')).json();
  assert.ok(leaderboard.length > 0);
  for (const [index, entry] of leaderboard.entries()) if (index) assert.ok(entry.points <= leaderboard[index - 1].points);
  const own = leaderboard.find(({ userId }) => userId === user.id);
  if (own) assert.equal(own.points, predictions[0].points ?? 0);

  const future = { innings: target.innings + 1, over: 5, bucket: '11+' };
  assert.equal((await request(path, { token, body: future })).status, 201);
  const duplicate = await request(path, { token, body: future });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).code, 'duplicate');
});
