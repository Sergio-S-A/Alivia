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
  }
  const {
    rows: [schema],
  } = await pool.query(`SELECT
    EXISTS (SELECT 1 FROM public.alivia_migrations WHERE name='0013_public_code_aliases.sql')
    AND EXISTS (SELECT 1 FROM public.alivia_migrations WHERE name='0014_national_territory.sql')
    AND EXISTS (SELECT 1 FROM public.alivia_migrations WHERE name='0015_national_scale.sql')
    AND EXISTS (SELECT 1 FROM public.alivia_migrations WHERE name='0016_notifications.sql')
    AND has_table_privilege('identity.notifications','SELECT,INSERT,UPDATE,DELETE')
    AND has_table_privilege('identity.notification_preferences','SELECT,INSERT,UPDATE')
    AND has_table_privilege('logistics.public_code_aliases','SELECT')
    AND has_sequence_privilege('logistics.request_code_seq','USAGE,UPDATE')
    AND has_sequence_privilege('logistics.dispatch_code_seq','USAGE,UPDATE') AS ready`);
  if (!schema?.ready)
    throw new Error('Verifica las migraciones y permisos de los códigos públicos.');
  const app = await buildApp({
    ...options,
    pool,
    storage,
    webDirectory,
    setupToken: options.setupToken,
    adminUsername: options.adminUsername,
    trustProxy: options.trustProxy,
    log: true,
  });
  app.addHook('onClose', close);
  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Iniciando cierre ordenado del servidor');
    const guard = setTimeout(() => {
      app.log.warn({ signal }, 'Cierre forzado tras agotarse el plazo de drenaje');
      process.exit(1);
    }, 12_000);
    guard.unref();
    void app
      .close()
      .then(() => {
        clearTimeout(guard);
        process.exit(0);
      })
      .catch((err) => {
        clearTimeout(guard);
        app.log.error({ err, signal }, 'Error durante el cierre ordenado');
        process.exit(1);
      });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  await app.listen({ host: options.host, port: options.port });
} catch (error) {
  await close();
  throw error;
}
