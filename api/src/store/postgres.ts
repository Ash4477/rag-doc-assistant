import pg from 'pg';
import { runMigrations } from './migrate.js';

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('error', (err) => console.error(`[pg] idle client error: ${err.message}`));
  return pool;
}

export async function migratePool(pool: pg.Pool): Promise<string[]> {
  return runMigrations(pool, (sql) => pool.query(sql));
}
