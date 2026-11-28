import { existsSync } from 'node:fs';
import { assertRuntimeMode, defaultDataDirectory, operationalMode } from '../server/auth.mjs';
import { initializeInstallation } from '../server/installation.mjs';

assertRuntimeMode();

if (operationalMode && !existsSync(defaultDataDirectory)) {
  const username = process.env.RETO21_BOOTSTRAP_USERNAME;
  if (!username) throw new Error('Prepara la base con sistema:inicializar o define RETO21_BOOTSTRAP_USERNAME para una instalación nueva.');
  const installation = initializeInstallation(defaultDataDirectory, username);
  console.log(`Instalación nueva preparada. Activa Superadmin en /configuracion con el código privado guardado en ${installation.setupFile}.`);
}

await import('../server/index.mjs');
