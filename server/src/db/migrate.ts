import { readdir, readFile } from 'node:fs/promises';
import { hashPassword, normalizeEmail, validPassword } from '../auth/password.ts';
import { createPool } from './pool.ts';

const migrations = new URL('../../../db/migrations/', import.meta.url);
const pool = createPool();

async function accountFromEnv(prefix: 'ADMIN' | 'DEMO_FAN', name: string, role: 'admin' | 'fan') {
  const rawEmail = process.env[`${prefix}_EMAIL`];
  const password = process.env[`${prefix}_PASSWORD`];
  if (!rawEmail && !password) return null;
  const email = normalizeEmail(rawEmail);
  if (!email || !validPassword(password)) throw new Error(`Set a valid ${prefix}_EMAIL and ${prefix}_PASSWORD of at least 12 characters.`);
  return { prefix, email, name, role, hash: await hashPassword(password) };
}

try {
  const accounts = [
    await accountFromEnv('ADMIN', 'Demo admin', 'admin'),
    await accountFromEnv('DEMO_FAN', 'Demo fan', 'fan'),
  ].filter((account) => account !== null);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(420301)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    const applied = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const installed = new Set(applied.rows.map(({ name }) => name));
    const filenames = (await readdir(migrations)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort();
    for (const name of filenames) {
      if (installed.has(name)) continue;
      await client.query(await readFile(new URL(name, migrations), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    for (const { prefix, email, name, role, hash } of accounts) {
      await client.query(
        'INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING',
        [email, name, hash, role],
      );
      const { rows } = await client.query<{ role: string }>('SELECT role FROM users WHERE email = $1', [email]);
      if (rows[0]?.role !== role) throw new Error(`${prefix}_EMAIL already belongs to an account with a different role. Choose another email.`);
    }
    await client.query('COMMIT');
    console.log('Database migrations are up to date.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
