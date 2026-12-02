import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createVerifiedBackup } from '../apps/api/src/recovery.mjs';
import { defaultDataDirectory } from '../apps/api/src/auth.mjs';

const dataDir = defaultDataDirectory;
if (!existsSync(join(dataDir, 'state.sqlite')))
  throw new Error('Inicia el MVP antes de respaldar la base.');
const destination = process.argv[2]
  ? resolve(process.argv[2])
  : join(dataDir, 'backups', `state-${new Date().toISOString().replaceAll(':', '-')}.sqlite`);
console.log(
  `Respaldo verificado: ${await createVerifiedBackup(join(dataDir, 'state.sqlite'), destination)}`,
);
