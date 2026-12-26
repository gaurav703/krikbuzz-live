import { readdir, readFile } from 'node:fs/promises';
import { hashPassword, normalizeEmail, validPassword } from '../auth/password.ts';
import { createPool } from './pool.ts';

const migrations = new URL('../../../db/migrations/', import.meta.url);
const pool = createPool();

try {
  const email = normalizeEmail(process.env.ADMIN_EMAIL);
  const password = process.env.ADMIN_PASSWORD;
  let adminHash: string | undefined;
  if (process.env.ADMIN_EMAIL || password) {
    if (!email || !validPassword(password)) throw new Error('Set a valid ADMIN_EMAIL and ADMIN_PASSWORD of at least 12 characters.');
    adminHash = await hashPassword(password);
  }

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
    if (email && adminHash) {
      await client.query(
        "INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Demo admin', $2, 'admin') ON CONFLICT (email) DO NOTHING",
        [email, adminHash],
      );
      const { rows } = await client.query<{ role: string }>('SELECT role FROM users WHERE email = $1', [email]);
      if (rows[0]?.role !== 'admin') throw new Error('ADMIN_EMAIL is already in use by a fan. Choose a separate admin email.');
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
