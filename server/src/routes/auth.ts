import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import type { Pool } from 'pg';
import { hashPassword, normalizeEmail, validPassword, verifyPassword } from '../auth/password.ts';

type User = { id: string; email: string; name: string; role: 'fan' | 'admin' };
const sessionDuration = 7 * 24 * 60 * 60 * 1000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function createSession() {
  const token = randomBytes(32).toString('base64url');
  return { token, digest: digest(token), expires: new Date(Date.now() + sessionDuration) };
}

function bearerToken(request: Request) {
  return request.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
}

export async function authenticatedUser(pool: Pool, request: Request) {
  const token = bearerToken(request);
  if (!token) return null;
  const { rows } = await pool.query<User>(`
    SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_digest = $1 AND s.expires_at > now()
  `, [digest(token)]);
  return rows[0] ?? null;
}

export function authRoutes(pool: Pool) {
  const routes = Router();
  const dummyHash = hashPassword(randomBytes(32).toString('base64url'));
  routes.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  routes.post('/signup', async (request, response) => {
    const email = normalizeEmail(request.body?.email);
    const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
    const password: unknown = request.body?.password;
    const problem = !name ? 'Enter your name.'
      : name.length > 80 ? 'Use a name of up to 80 characters.'
      : !email ? 'Enter a valid email.'
      : !validPassword(password) ? 'Use a password of at least 12 characters and at most 256 bytes.' : null;
    if (problem || !email || !validPassword(password)) {
      response.status(400).json({ error: problem });
      return;
    }

    const session = createSession();
    const { rows } = await pool.query<User>(`
      WITH new_user AS (
        INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
        ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role
      ), new_session AS (
        INSERT INTO sessions (token_digest, user_id, expires_at)
        SELECT $4, id, $5 FROM new_user
      )
      SELECT id, email, name, role FROM new_user
    `, [email, name, await hashPassword(password), session.digest, session.expires]);
    if (!rows[0]) {
      response.status(409).json({ error: 'An account already uses this email.' });
      return;
    }
    response.status(201).json({ token: session.token, user: rows[0] });
  });

  routes.post('/login', async (request, response) => {
    const email = normalizeEmail(request.body?.email);
    const password: unknown = request.body?.password;
    if (!email || !validPassword(password)) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const { rows } = await pool.query<User & { password_hash: string }>(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1', [email],
    );
    const account = rows[0];
    const valid = await verifyPassword(password, account?.password_hash ?? await dummyHash);
    if (!account || !valid) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const { id, name, role } = account;
    const session = createSession();
    await pool.query('INSERT INTO sessions (token_digest, user_id, expires_at) VALUES ($1, $2, $3)', [session.digest, id, session.expires]);
    response.json({ token: session.token, user: { id, email, name, role } });
  });

  routes.post('/logout', async (request, response) => {
    const token = bearerToken(request);
    if (token) await pool.query('DELETE FROM sessions WHERE token_digest = $1', [digest(token)]);
    response.sendStatus(204);
  });

  return routes;
}
