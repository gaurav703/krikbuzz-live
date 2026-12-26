import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;

function post(path, data, token) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(data),
  });
}

test('public frontend, health and demo match', async () => {
  const frontend = await fetch(base);
  assert.equal(frontend.status, 200);
  assert.match(await frontend.text(), /<title>Krikbuzz Live<\/title>/);
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const matches = await fetch(`${base}/api/matches`);
  assert.equal(matches.status, 200);
  assert.ok((await matches.json()).matches.some(({ id }) => id === 'demo'));
});

test('signup, duplicate, login and admin guard', async () => {
  const email = `phase1-${randomUUID()}@example.test`;
  const password = randomUUID();
  const payload = { email, name: 'Phase 1 test', password, role: 'admin' };
  const signup = await post('/api/auth/signup', payload);
  assert.equal(signup.status, 201);
  const account = await signup.json();
  assert.equal(account.user.role, 'fan');
  assert.deepEqual(Object.keys(account.user).sort(), ['email', 'id', 'name', 'role']);
  assert.match(account.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await post('/api/auth/signup', { ...payload, email: email.toUpperCase() })).status, 409);
  assert.equal((await post('/api/auth/login', { email, password: randomUUID() })).status, 401);
  const login = await post('/api/auth/login', { email, password });
  assert.equal(login.status, 200);
  const session = await login.json();
  assert.equal(session.user.id, account.user.id);
  assert.notEqual(session.token, account.token);
  const simulation = '/api/matches/demo/simulate';
  assert.equal((await post(simulation, {})).status, 401);
  assert.equal((await post(simulation, {}, session.token)).status, 403);
  assert.equal((await post('/api/auth/logout', {}, session.token)).status, 204);
  assert.equal((await post(simulation, {}, session.token)).status, 401);
});

test('provisioned admin passes the simulation authorization gate', { skip: !adminEmail || !adminPassword }, async () => {
  const login = await post('/api/auth/login', { email: adminEmail, password: adminPassword });
  assert.equal(login.status, 200);
  const { user, token } = await login.json();
  assert.equal(user.role, 'admin');
  const response = await post('/api/matches/demo/simulate', {}, token);
  assert.equal(response.status, 200);
  const { ball } = await response.json();
  assert.equal(ball.type, 'ball');
  assert.ok(Number.isInteger(ball.seq));
  assert.equal((await post('/api/matches/missing/simulate', {}, token)).status, 404);
});

const fanEmail = process.env.DEMO_FAN_EMAIL;
const fanPassword = process.env.DEMO_FAN_PASSWORD;
test('seeded demo fan can log in without admin access', { skip: !fanEmail || !fanPassword }, async () => {
  const login = await post('/api/auth/login', { email: fanEmail, password: fanPassword });
  assert.equal(login.status, 200);
  const { user, token } = await login.json();
  assert.equal(user.role, 'fan');
  assert.equal((await post('/api/matches/demo/simulate', {}, token)).status, 403);
});
