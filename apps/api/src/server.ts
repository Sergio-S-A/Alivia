import { buildApp } from './app.ts';
import { config } from './infra/config.ts';
import { connect } from './infra/database.ts';
import { migrate } from './infra/migrate.ts';
import { objectStorage } from './infra/storage.ts';
import { fileURLToPath } from 'node:url';

const options = config(process.env);
const pool = connect(options.database, { max: options.dbPoolMax });
const storage = options.storage ? objectStorage(options.storage) : undefined;
const webDirectory = options.serveWeb
  ? fileURLToPath(new URL('../../web/dist/', import.meta.url))
  : undefined;
async function close() {
  storage?.close();
  await pool.end();
}
try {
  if (options.autoMigrate) {
    await migrate(pool);
  } else {
    await pool.query('SELECT name FROM public.alivia_migrations LIMIT 1');
  }
  const app = await buildApp({
    ...options,
    pool,
    storage,
    webDirectory,
    setupToken: options.setupToken,
    adminUsername: options.adminUsername,
    docsEnabled: options.docsEnabled,
    trustProxy: options.trustProxy,
    log: true,
  });
  app.addHook('onClose', close);
  process.once('SIGTERM', () => void app.close());
  process.once('SIGINT', () => void app.close());
  await app.listen({ host: options.host, port: options.port });
} catch (error) {
  await close();
  throw error;
}
