import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { cleanUsernameState } from './clean-start.mjs';
import { openStore } from './database.mjs';

export function initializeInstallation(directory, username, { trainingWorkspace = false } = {}) {
  const target = resolve(directory);
  if (existsSync(target))
    throw new Error(
      'El directorio ya existe. Usa uno nuevo; este comando no borra ni sobrescribe bases.',
    );
  const { state, token } = cleanUsernameState(username, { trainingWorkspace });
  mkdirSync(target, { recursive: true, mode: 0o700 });
  writeFileSync(join(target, 'state.json'), JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  const setupFile = join(target, 'configuracion-inicial.txt');
  writeFileSync(
    setupFile,
    `Alivía — configuración inicial\n\nAbre /configuracion en la instancia que use esta base.\nTipo de acceso: Superadmin\nUsuario reservado: ${state.bootstrap.username}\nCódigo local de configuración (un solo uso):\n${token}\n\nElige allí tu nombre y contraseña. No compartas este archivo.\nEl código vence en siete días y deja de servir al activar la cuenta.\n`,
    { flag: 'wx', mode: 0o600 },
  );
  const store = openStore(target, { allowCreate: false });
  try {
    return {
      directory: target,
      integrity: store.integrity(),
      setupFile,
      trainingWorkspace,
      activeUsers: 0,
      reservedAdministrators: 1,
    };
  } finally {
    store.close();
  }
}
