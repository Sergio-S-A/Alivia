import { resolve, join, dirname } from 'node:path';
import { connect } from 'node:net';
import { inspectReset, prepareReset, applyReset } from '../apps/api/src/reset-operation.mjs';

const [directory, username, operator, ...options] = process.argv.slice(2);
if (!directory || !username || !operator || options.some((value) => value !== '--apply'))
  throw new Error(
    'Uso: npm run sistema:reiniciar -- DIRECTORIO_ACTIVO USUARIO_SUPERADMIN OPERADOR [--apply]',
  );
const source = resolve(directory);
const preview = inspectReset(source, username);
console.log(
  JSON.stringify({ mode: options.includes('--apply') ? 'apply' : 'inspect', ...preview }, null, 2),
);
if (!options.includes('--apply')) process.exit(0);
const listening = await new Promise((done) => {
  const socket = connect({ host: '127.0.0.1', port: Number(process.env.PORT || 4173) });
  const finish = (value) => {
    socket.destroy();
    done(value);
  };
  socket.setTimeout(1000, () => finish(false));
  socket.once('connect', () => finish(true));
  socket.once('error', () => finish(false));
});
if (listening)
  throw new Error('Detén la instancia local antes de aplicar el reinicio. No se modificó su base.');
const timestamp = new Date().toISOString().replaceAll(':', '-');
const packageDirectory = join(dirname(source), 'reinicios', `reset-${timestamp}`);
const prepared = await prepareReset(source, username, operator, packageDirectory);
const result = applyReset(prepared, `${source}-archivada-${timestamp}`);
console.log(JSON.stringify(result, null, 2));
