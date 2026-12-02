import { createInterface } from 'node:readline/promises';
import { passwordRecord, defaultDataDirectory } from '../apps/api/src/auth.mjs';
import { openStore } from '../apps/api/src/database.mjs';

const dir = defaultDataDirectory;
if (!process.stdin.isTTY)
  throw new Error(
    'Ejecuta este comando en una terminal interactiva; no pases contraseñas por argumentos.',
  );
const catalogStore = openStore(dir, { allowCreate: false });
const catalog = catalogStore.read(),
  usernameMode = Boolean(catalog.identityAccessVersion);
const activeUsers = catalog.users.filter((u) => u.active);
catalogStore.close();
console.log('Cuentas personales activas:');
activeUsers.forEach((u) =>
  console.log(
    `${u.id} · ${u.name} · ${
      usernameMode
        ? catalog.loginAliases
            .filter((a) => a.userId === u.id)
            .map((a) => `${a.username} (${a.accessType})`)
            .join(', ')
        : u.role
    }`,
  ),
);
const prompt = createInterface({ input: process.stdin, output: process.stdout });
const userId = (await prompt.question('Identificador de la persona: ')).trim();
const user = activeUsers.find((u) => u.id === userId);
if (!user) {
  prompt.close();
  throw new Error('Cargo inexistente.');
}
const email = usernameMode
  ? null
  : (await prompt.question('Correo de acceso: ')).trim().toLowerCase();
prompt.close();
if (!usernameMode && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith('@demo.local')))
  throw new Error('Usa un correo propio válido.');
async function hidden(label) {
  process.stdout.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', read);
      process.stdout.write('\n');
    };
    const read = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\u0003') {
          finish();
          reject(new Error('Configuración cancelada.'));
          return;
        }
        if (char === '\r' || char === '\n') {
          finish();
          resolve(value);
          return;
        }
        if (char === '\u007f') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    process.stdin.on('data', read);
  });
}
const password = await hidden('Contraseña (12 caracteres mínimo; entrada oculta): ');
if (password !== (await hidden('Repite la contraseña: ')))
  throw new Error('Las contraseñas no coinciden.');
const record = { userId, email, active: true, ...passwordRecord(password) };
const store = openStore(dir, { allowCreate: false });
try {
  store.configureAccount(record);
} finally {
  store.close();
}
console.log(
  `Cuenta configurada para ${user.role}. Se guardó únicamente el hash. Las sesiones anteriores quedan revocadas; inicia sesión con la nueva credencial.`,
);
