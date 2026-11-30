import { buildApp } from './app.ts';
import { config } from './infra/config.ts';
import { connect } from './infra/database.ts';
import { objectStorage } from './infra/storage.ts';

const options = config(process.env);
const pool = connect(options.database);
const storage = options.storage ? objectStorage(options.storage) : undefined;
async function close() {
  storage?.close();
  await pool.end();
}
try {
  await pool.query('SELECT name FROM public.alivia_migrations LIMIT 1');
  const app = await buildApp({ ...options, pool, storage, log: true });
  app.addHook('onClose', close);
  process.once('SIGTERM', () => void app.close());
  process.once('SIGINT', () => void app.close());
  await app.listen({ host: options.host, port: options.port });
} catch (error) {
  await close();
  throw error;
}
