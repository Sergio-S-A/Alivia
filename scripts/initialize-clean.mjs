import { initializeInstallation } from '../apps/api/src/installation.mjs';

const [directory, username] = process.argv.slice(2);
if (!directory || !username || directory.startsWith('--'))
  throw new Error('Uso: npm run sistema:inicializar -- DIRECTORIO USUARIO');
console.log(JSON.stringify(initializeInstallation(directory, username)));
