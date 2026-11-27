import { loadConfig, loadDotEnv } from './config.js';
import { createPool, migratePool } from './store/postgres.js';

loadDotEnv();
const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
try {
  const applied = await migratePool(pool);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
} finally {
  await pool.end();
}
