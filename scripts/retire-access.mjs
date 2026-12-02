import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, openSync, closeSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openStore } from '../apps/api/src/database.mjs';

const [directory, operator, ...options] = process.argv.slice(2);
if (!directory || !operator || options.some((o) => o !== '--apply'))
  throw new Error('Uso: npm run accesos:retirar -- DIRECTORIO OPERADOR [--apply]');
const target = resolve(directory),
  source = new DatabaseSync(join(target, 'state.sqlite'), { readOnly: true });
const counts = {};
for (const table of ['users', 'communes', 'requests', 'lots', 'dispatches', 'receipts'])
  counts[table] = source.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
const active = source
  .prepare("SELECT count(*) AS n FROM users WHERE json_extract(data, '$.active') = 1")
  .get().n;
console.log(
  JSON.stringify({
    target: join(target, 'state.sqlite'),
    counts,
    activeUsers: active,
    apply: options.includes('--apply'),
  }),
);
if (!options.includes('--apply')) {
  source.close();
  process.exit(0);
}
const folder = join(target, 'backups', `before-access-retirement-${Date.now()}`);
mkdirSync(folder, { recursive: true, mode: 0o700 });
const snapshot = join(folder, 'state.sqlite');
closeSync(openSync(snapshot, 'wx', 0o600));
await backup(source, snapshot);
source.close();
chmodSync(snapshot, 0o600);
const copy = new DatabaseSync(snapshot, { readOnly: true });
try {
  if (
    copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    copy.prepare('PRAGMA foreign_key_check').all().length
  )
    throw new Error('Respaldo inválido: no se retiraron accesos.');
} finally {
  copy.close();
}
const store = openStore(target, { allowCreate: false });
try {
  if (store.read().communityAccessVersion)
    throw new Error(
      'Este comando retira el acceso legado; no se aplica al registro nuevo de comunidades.',
    );
  const result = store.retireAccess(
    operator,
    'Inicio limpio autorizado: retirar accesos anteriores y conservar historial.',
  );
  const state = store.read();
  for (const [table, count] of Object.entries(counts))
    if (state[table].length !== count)
      throw new Error('El número de registros históricos cambió. Revisa el respaldo.');
  console.log(
    JSON.stringify({
      ...result,
      backup: snapshot,
      integrity: store.integrity(),
      preserved: counts,
    }),
  );
} finally {
  store.close();
}
