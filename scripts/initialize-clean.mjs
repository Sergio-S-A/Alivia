import { initializeInstallation } from '../server/installation.mjs';

const args = process.argv.slice(2), trainingWorkspace = args[0] === '--simulacro';
const [directory, username] = args.slice(trainingWorkspace ? 1 : 0);
if (!directory || !username) throw new Error('Uso: npm run sistema:inicializar -- DIRECTORIO_NUEVO USUARIO_SUPERADMIN');
console.log(JSON.stringify(initializeInstallation(directory, username, { trainingWorkspace })));
