import { connect } from '../src/infra/database.ts';
import { databaseUrl } from '../src/infra/config.ts';
import { objectStorage } from '../src/infra/storage.ts';
import { readSnapshot, ImportError } from './sqlite-import/source.mjs';
import { planImport } from './sqlite-import/plan.mjs';
import { importPostgres } from './sqlite-import/postgres.mjs';

function configuredStorage() {
  const {
    ALIVIA_R2_ENDPOINT: endpoint,
    ALIVIA_R2_BUCKET: bucket,
    ALIVIA_R2_ACCESS_KEY_ID: accessKeyId,
    ALIVIA_R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = process.env;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey)
    throw new ImportError('Configura las cuatro variables ALIVIA_R2_* para importar evidencias.');
  const url = URL.parse(endpoint);
  if (
    !url ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
  )
    throw new ImportError('Usa HTTPS para el almacenamiento remoto de evidencias.');
  return objectStorage({ endpoint, bucket, accessKeyId, secretAccessKey });
}

const [mode, snapshot, ...extra] = process.argv.slice(2);
let pool, storage;
try {
  if (!['plan', 'apply', 'verify'].includes(mode) || !snapshot || extra.length)
    throw new ImportError('Uso: npm run db:import:sqlite -- <plan|apply|verify> <respaldo.sqlite>');
  const plan = planImport(readSnapshot(snapshot));
  let status = 'planned';
  if (mode !== 'plan') {
    const url = databaseUrl.safeParse(process.env.ALIVIA_DATABASE_URL);
    if (!url.success) throw new ImportError('Indica la base destino en ALIVIA_DATABASE_URL.');
    if (plan.evidence.length) storage = configuredStorage();
    pool = connect(url.data);
    status = await importPostgres(pool, plan, mode, storage);
  }
  console.log(JSON.stringify({ status, ...plan.summary }, null, 2));
} catch (error) {
  const message =
    error instanceof ImportError
      ? error.message
      : error.code === 'ENOENT'
        ? 'Falta el respaldo SQLite o su manifiesto de verificación.'
        : error.code === 'ECONNREFUSED'
          ? 'No hay conexión con PostgreSQL en el destino indicado.'
          : 'No se pudo procesar el respaldo o conectar con el destino.';
  console.error(JSON.stringify({ status: 'failed', error: message }));
  process.exitCode = 1;
} finally {
  storage?.close();
  await pool?.end();
}
