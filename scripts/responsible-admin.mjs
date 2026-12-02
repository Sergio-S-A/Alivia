import { createInterface } from 'node:readline/promises';
import { userInfo } from 'node:os';
import { passwordRecord, defaultDataDirectory } from '../apps/api/src/auth.mjs';
import { openStore } from '../apps/api/src/database.mjs';
const [action, userId] = process.argv.slice(2);
if (!process.stdin.isTTY || !['replace', 'revoke'].includes(action) || !userId)
  throw new Error(
    'Uso en terminal local autorizada: npm run responsables -- replace|revoke ID_PERSONA',
  );
const store = openStore(defaultDataDirectory, { allowCreate: false });
const prompt = createInterface({ input: process.stdin, output: process.stdout });
try {
  const reason = (await prompt.question('Motivo de la intervención: ')).trim();
  if (!reason) throw new Error('El motivo es obligatorio.');
  const operator = userInfo().username;
  if (action === 'revoke') {
    store.revokeSessions(userId, operator, reason);
    prompt.close();
    console.log('Sesiones revocadas.');
  } else {
    const name = (await prompt.question('Nombre de la nueva persona responsable: ')).trim();
    const email = (await prompt.question('Correo personal de acceso: ')).trim().toLowerCase();
    prompt.close();
    const { hiddenPassword } = await import('./terminal-password.mjs');
    const password = await hiddenPassword('Nueva contraseña (entrada oculta): ');
    if (password !== (await hiddenPassword('Repetir contraseña: ')))
      throw new Error('Las contraseñas no coinciden.');
    const result = store.replaceResponsible(
      userId,
      { name, email, ...passwordRecord(password) },
      operator,
      reason,
    );
    console.log(
      `Responsable sustituido: ${result.id}. La identidad anterior y su historial se conservan; sus sesiones ya no son válidas.`,
    );
  }
} finally {
  prompt.close();
  store.close();
}
