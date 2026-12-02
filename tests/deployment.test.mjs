import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

async function unusedPort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolve);
  });
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function start(t, overrides = {}) {
  const port = await unusedPort(),
    base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    RETO21_MODE: 'demo',
    HOST: '0.0.0.0',
    PORT: String(port),
    PUBLIC_ORIGIN: '',
    RENDER_EXTERNAL_URL: '',
    RETO21_DATA_DIR: mkdtempSync(join(tmpdir(), 'reto21-deploy-')),
    ...overrides,
  };
  const child = spawn(process.execPath, ['scripts/start-deployment.mjs'], {
    cwd: resolve('.'),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stop = async () => {
    if (child.exitCode === null) {
      const done = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await done;
    }
  };
  t.after(stop);
  let output = '';
  await new Promise((resolve, reject) => {
    let errors = '';
    const timer = setTimeout(() => reject(new Error('La aplicación no arrancó.')), 15000);
    child.stderr.on('data', (chunk) => {
      errors += chunk;
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Arranque fallido (${code}): ${errors}`));
    });
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('Prototipo local:')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  return {
    base,
    stop,
    output: () => output,
    login: (email, origin = base) =>
      fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email, password: 'Demo2026!' }),
      }),
  };
}

test('NODE_ENV production conserva los accesos operativos y la geometría de Piura', async (t) => {
  const server = await start(t);
  assert.deepEqual(await (await fetch(server.base + '/api/health')).json(), {
    ok: true,
    schemaVersion: 7,
    maintenance: { ok: true },
  });
  assert.equal((await fetch(server.base + '/api/demo-accounts')).status, 404);
  assert.equal((await fetch(server.base + '/api/geography/catalog')).status, 404);
  for (const [email, role] of [
    ['catacaos@demo.local', 'COM'],
    ['amanecer@demo.local', 'ONG'],
    ['brigada@demo.local', 'BRI'],
  ]) {
    const login = await server.login(email);
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const state = await (
      await fetch(server.base + '/api/state', { headers: { Cookie: cookie } })
    ).json();
    assert.equal(state.user.role, role);
  }
  assert.equal((await server.login('defensa@demo.local')).status, 401);
  const district = await (await fetch(server.base + '/api/territory/district/200104')).json();
  assert.equal(district.features[0].properties.code, '200104');
});

test('despliegue: primer arranque reserva Superadmin, activa cuentas propias y las conserva al reiniciar', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'alivia-operation-deploy-')),
    directory = join(parent, 'operation');
  const demo = join(parent, 'demo');
  mkdirSync(demo);
  writeFileSync(join(demo, 'state.json'), 'historial anterior que debe conservarse');
  const env = {
    RETO21_MODE: 'operation',
    RETO21_DATA_DIR: directory,
    RETO21_BOOTSTRAP_USERNAME: 'superadmin',
  };
  const server = await start(t, env);
  const status = await (await fetch(`${server.base}/api/public-status`)).json();
  assert.deepEqual(status, {
    trainingWorkspace: false,
    setupPending: true,
    registrationEnabled: false,
    usernameAccess: true,
    setupUsername: 'superadmin',
  });
  assert.equal((await fetch(`${server.base}/api/demo-accounts`)).status, 404);
  const setupFile = join(directory, 'configuracion-inicial.txt'),
    setup = readFileSync(setupFile, 'utf8');
  const token = setup.match(/\n([a-f0-9]{64})\n/)[1],
    password = 'Acceso-sintetico-despliegue-2026!';
  assert.equal(statSync(setupFile).mode & 0o777, 0o600);
  assert.equal(server.output().includes(token), false);
  const publicFile = await (await fetch(`${server.base}/configuracion-inicial.txt`)).text();
  assert.equal(publicFile.includes(token), false);
  assert.notEqual(publicFile, setup);
  const call = (base, path, input) =>
    fetch(`${base}/api/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify(input),
    });
  const activation = await call(server.base, 'setup', {
    token,
    name: 'Administradora de prueba',
    password,
  });
  assert.equal(activation.status, 201);
  const cookie = activation.headers.get('set-cookie').split(';')[0];
  const state = await (
    await fetch(`${server.base}/api/state`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(state.user.role, 'ADMIN');
  assert.equal(state.demoMode, false);
  assert.equal(state.simulatedOperations, false);
  const user = await call(server.base, 'register', {
    name: 'Persona de prueba',
    username: 'comunidad_prueba',
    accessType: 'COM',
    password,
  });
  assert.equal(user.status, 201);
  const registered = await user.json();
  await server.stop();

  const restarted = await start(t, { ...env, RETO21_BOOTSTRAP_USERNAME: 'otro_nombre' });
  assert.deepEqual(await (await fetch(`${restarted.base}/api/public-status`)).json(), {
    trainingWorkspace: false,
    setupPending: false,
    registrationEnabled: true,
    usernameAccess: true,
  });
  const adminLogin = await call(restarted.base, 'login', {
    username: 'superadmin',
    accessType: 'ADMIN',
    password,
  });
  assert.equal(adminLogin.status, 200);
  assert.equal((await adminLogin.json()).user.name, 'Administradora de prueba');
  const personalLogin = await call(restarted.base, 'login', {
    username: 'comunidad_prueba',
    accessType: 'COM',
    password,
  });
  assert.equal(personalLogin.status, 200);
  assert.equal((await personalLogin.json()).user.id, registered.user.id);
  assert.equal(
    (await call(restarted.base, 'setup', { token, name: 'Otra persona', password })).status,
    410,
  );
  assert.equal(readFileSync(setupFile, 'utf8'), setup);
  assert.equal(
    readFileSync(join(demo, 'state.json'), 'utf8'),
    'historial anterior que debe conservarse',
  );
});

test('despliegue: no inicializa sobre un directorio existente sin base ni sobrescribe sus archivos', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'alivia-incomplete-deploy-'));
  writeFileSync(join(directory, 'nota.txt'), 'conservar');
  await assert.rejects(
    start(t, {
      RETO21_MODE: 'operation',
      RETO21_DATA_DIR: directory,
      RETO21_BOOTSTRAP_USERNAME: 'superadmin',
    }),
    /base provisionada/,
  );
  assert.deepEqual(readdirSync(directory), ['nota.txt']);
  assert.equal(readFileSync(join(directory, 'nota.txt'), 'utf8'), 'conservar');
});

test('despliegue: exige un usuario inicial válido antes de crear una instalación', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'alivia-invalid-deploy-'));
  for (const username of ['', 'usuario con espacios']) {
    const directory = join(parent, username ? 'invalid' : 'missing');
    await assert.rejects(
      start(t, {
        RETO21_MODE: 'operation',
        RETO21_DATA_DIR: directory,
        RETO21_BOOTSTRAP_USERNAME: username,
      }),
      username ? /Usuario inicial inválido/ : /RETO21_BOOTSTRAP_USERNAME/,
    );
    assert.equal(existsSync(directory), false);
  }
  const directory = join(parent, 'invalid-mode');
  await assert.rejects(
    start(t, {
      RETO21_MODE: 'incorrecto',
      RETO21_DATA_DIR: directory,
      RETO21_BOOTSTRAP_USERNAME: 'superadmin',
    }),
    /RETO21_MODE debe ser/,
  );
  assert.equal(existsSync(directory), false);
});

test('Render usa el origen HTTPS asignado, emite cookie Secure y rechaza otro origen', async (t) => {
  const origin = 'https://reto21-demo.example.test';
  const server = await start(t, { RENDER_EXTERNAL_URL: origin });
  const login = await server.login('brigada@demo.local', origin);
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /; Secure/);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await server.login('brigada@demo.local', 'https://otro.example.test')).status, 403);
});

test('PUBLIC_ORIGIN prevalece para un dominio propio sobre RENDER_EXTERNAL_URL', async (t) => {
  const origin = 'https://piura.example.test',
    assigned = 'https://reto21-demo.example.test';
  const server = await start(t, { PUBLIC_ORIGIN: origin, RENDER_EXTERNAL_URL: assigned });
  assert.equal((await server.login('brigada@demo.local', origin)).status, 200);
  assert.equal((await server.login('brigada@demo.local', assigned)).status, 403);
});

test('production sin modo demo sigue exigiendo cuentas propias', async () => {
  const port = await unusedPort();
  const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RETO21_MODE: '',
      PUBLIC_ORIGIN: '',
      RENDER_EXTERNAL_URL: '',
      PORT: String(port),
      RETO21_DATA_DIR: mkdtempSync(join(tmpdir(), 'reto21-private-')),
      RETO21_ACCOUNTS_FILE: join(tmpdir(), `reto21-no-accounts-${port}.json`),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (chunk) => {
    errors += chunk;
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  assert.equal(code, 1);
  assert.match(errors, /base provisionada/);
});
