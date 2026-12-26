// Creates a migrated temporary schema so tests never touch the running demo.
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export async function createTestSchema(connectionString) {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const setup = new pg.Pool({ connectionString, max: 1 });
  await setup.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
  async function drop() {
    await pool.end();
    await setup.query(`DROP SCHEMA ${schema} CASCADE`);
    await setup.end();
  }
  try {
    const directory = new URL('../../db/migrations/', import.meta.url);
    for (const name of (await readdir(directory)).sort()) await pool.query(await readFile(new URL(name, directory), 'utf8'));
  } catch (error) {
    await drop();
    throw error;
  }
  return { schema, pool, drop };
}
