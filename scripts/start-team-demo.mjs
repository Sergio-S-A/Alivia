import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Indica un PORT válido.');

const codespaces = process.env.CODESPACES === 'true';
let origin = new URL(`http://127.0.0.1:${port}`).origin;
if (codespaces) {
  const code = process.env.CODESPACE_NAME ?? '';
  const domain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ?? '';
  const hostname = `${code}-${port}.${domain}`;
  const label = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
  if (!label.test(code) || !domain.includes('.') || !hostname.split('.').every(part => label.test(part)))
    throw new Error('Faltan los datos del reenvío de puertos del Codespace.');
  origin = `https://${hostname}`;
}

const npm = process.env.npm_execpath;
if (!npm) throw new Error('Inicia la demostración con npm run demo.');
const build = spawnSync(process.execPath, [npm, 'run', 'build'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, VITE_SHOW_PRACTICE_LABEL: 'true', VITE_DEMO_USERNAMES: '{}' },
  stdio: 'inherit',
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

// The synthetic installation uses its own database and never imports operating credentials.
for (const name of Object.keys(process.env)) {
  if (name.startsWith('RETO21_') || name.startsWith('MAP_')) delete process.env[name];
}
Object.assign(process.env, {
  NODE_ENV: 'production',
  HOST: codespaces ? '0.0.0.0' : '127.0.0.1',
  PORT: String(port),
  PUBLIC_ORIGIN: origin,
  RETO21_MODE: 'operation',
  RETO21_PUBLIC_DEMO: 'true',
  RETO21_LOCAL_TEAM_DEMO: 'true',
  RETO21_DATA_DIR: fileURLToPath(new URL('../.local/team-demo', import.meta.url)),
});
console.log(`Demostración sintética: ${origin}/login`);
await import('./start-public-demo.mjs');
