import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openStore } from './database.mjs';
import { cleanUsernameState } from './clean-start.mjs';
import { activateAdministrator } from './communities.mjs';

export const DEFAULT_PRODUCTION_ADMIN = Object.freeze({
  username: 'alivia_central',
  name: 'Superadministrador',
  salt: '231d6dd58c43943041abfc27fa1bd156',
  passwordHash:
    '405a82e7e0475371194035deb76d0154b84d8a3bc8250015426c824377c1b3fb2025250e870218710f20e983f1cac521353dff5b96e71187cfcac75953359efb',
});

export function prepareCleanProduction(directory, options = {}) {
  const target = resolve(directory);
  if (existsSync(target)) {
    if (!existsSync(join(target, 'state.sqlite'))) {
      throw new Error('El directorio de datos existe pero no contiene una base SQLite válida.');
    }
    let isLegacyPublicDemo;
    let existingUsers;
    const existing = new DatabaseSync(join(target, 'state.sqlite'), { readOnly: true });
    try {
      const settings = existing
        .prepare(
          "SELECT key, value FROM settings WHERE key IN ('publicDemoVersion', 'trainingWorkspace')",
        )
        .all();
      const markers = Object.fromEntries(
        settings.map(({ key, value }) => [key, JSON.parse(value)]),
      );
      isLegacyPublicDemo = markers.publicDemoVersion === 1 && markers.trainingWorkspace === true;
      existingUsers = existing.prepare('SELECT count(*) AS users FROM users').get().users;
    } finally {
      existing.close();
    }
    if (!isLegacyPublicDemo || !options.replacePublicDemo) {
      return { created: false, users: existingUsers };
    }
    rmSync(target, { recursive: true, force: true });
  }

  const username =
    options.username ?? process.env.RETO21_ADMIN_USERNAME ?? DEFAULT_PRODUCTION_ADMIN.username;
  const name = options.name ?? process.env.RETO21_ADMIN_NAME ?? DEFAULT_PRODUCTION_ADMIN.name;
  const salt = options.salt ?? process.env.RETO21_ADMIN_SALT ?? DEFAULT_PRODUCTION_ADMIN.salt;
  const passwordHash =
    options.passwordHash ??
    process.env.RETO21_ADMIN_PASSWORD_HASH ??
    DEFAULT_PRODUCTION_ADMIN.passwordHash;

  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(passwordHash)) {
    throw new Error('Credenciales iniciales de Superadmin con formato de hash inválido.');
  }

  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), '.alivia-prod-'));
  let store = null;
  try {
    const { state, token } = cleanUsernameState(username, { trainingWorkspace: false });
    writeFileSync(join(staging, 'state.json'), JSON.stringify(state), { flag: 'wx', mode: 0o600 });
    store = openStore(staging, { allowCreate: false });
    store.enroll((d) =>
      activateAdministrator(
        d,
        { token, name, password: randomBytes(16).toString('hex') },
        { salt, passwordHash },
      ),
    );
    store.update((d) => {
      d.audit = [];
    });
    if (store.read().users.length !== 1 || !store.integrity().ok) {
      throw new Error('La base operativa limpia no quedó íntegra.');
    }
    store.close();
    store = null;
    renameSync(staging, target);
    return { created: true, users: 1 };
  } catch (error) {
    if (store) store.close();
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}
