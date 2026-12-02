import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { operationState } from '../apps/api/src/provision.mjs';
import { openStore } from '../apps/api/src/database.mjs';
const [catalogPath, directory, operator, source] = process.argv.slice(2);
if (!source)
  throw new Error(
    'Uso: npm run operacion:inicializar -- catalogo.json carpeta-nueva OPERADOR "PROCEDENCIA"',
  );
const target = resolve(directory);
if (existsSync(target))
  throw new Error('El destino debe ser una carpeta nueva; no se modifica ningún dato existente.');
const state = operationState(
  JSON.parse(readFileSync(resolve(catalogPath), 'utf8')),
  operator,
  source,
);
mkdirSync(target, { recursive: true, mode: 0o700 });
writeFileSync(join(target, 'state.json'), JSON.stringify(state), { mode: 0o600, flag: 'wx' });
const store = openStore(target, { allowCreate: false });
try {
  store.integrity();
  console.log(
    'Base operativa vacía inicializada. Configura cuentas personales, activa una emergencia y registra existencias verificadas antes de operar. La procedencia es declarada por el operador, no verificada automáticamente.',
  );
} finally {
  store.close();
}
