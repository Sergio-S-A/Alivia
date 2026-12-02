import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createSeed } from '../apps/api/src/seed.mjs';
import { passwordRecord, readAccounts } from '../apps/api/src/auth.mjs';
import { openStore } from '../apps/api/src/database.mjs';

test('modo de operación: credenciales propias, permisos, origen, cookies y persistencia de identidades', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reto21-operation-')),
    port = 4900 + Math.floor(Math.random() * 400),
    base = `http://127.0.0.1:${port}`,
    origin = 'https://piura.example.test';
  const d = createSeed(),
    pass = 'Credencial-de-prueba-2026!',
    roles = ['COM', 'ONG', 'BRI'];
  const users = roles.map((role) => d.users.find((u) => u.role === role));
  writeFileSync(join(dir, 'state.json'), JSON.stringify(d));
  const accounts = users.map((u) => ({
    userId: u.id,
    email: `${u.role.toLowerCase()}@prueba.test`,
    ...passwordRecord(pass),
    active: true,
  }));
  writeFileSync(join(dir, 'accounts.json'), JSON.stringify(accounts), { mode: 0o600 });
  const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      PORT: String(port),
      RETO21_DATA_DIR: dir,
      RETO21_MODE: 'operation',
      PUBLIC_ORIGIN: origin,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      const done = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await done;
    }
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Servidor no disponible')), 10000);
    child.stdout.on('data', (v) => {
      if (String(v).includes('Prototipo local:')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code) {
        clearTimeout(timer);
        reject(new Error('Error de arranque en operación'));
      }
    });
  });
  const login = async (email, password = pass, headerOrigin = origin) =>
    fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { Origin: headerOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  await t.test(
    'sin listado público de cuentas ni acceso por contraseña demo; los roles operativos inician con cuenta propia',
    async () => {
      assert.equal((await fetch(`${base}/api/demo-accounts`)).status, 404);
      assert.equal((await login('catacaos@demo.local', 'Demo2026!')).status, 401);
      for (const role of roles) {
        const response = await login(`${role.toLowerCase()}@prueba.test`);
        assert.equal(response.status, 200);
        assert.equal((await response.json()).user.role, role);
        assert.match(response.headers.get('set-cookie'), /HttpOnly/);
        assert.match(response.headers.get('set-cookie'), /SameSite=Strict/);
        assert.match(response.headers.get('set-cookie'), /Secure/);
        assert.ok(response.headers.get('strict-transport-security'));
      }
    },
  );
  await t.test(
    'origen ajeno se rechaza, cuentas sin configurar quedan inactivas y repetición de claves no simula otra acción',
    async () => {
      assert.equal(
        (await login('ong@prueba.test', pass, 'https://ajeno.example.test')).status,
        403,
      );
      assert.equal((await login('puente@demo.local', 'Demo2026!')).status, 401);
      const response = await login('ong@prueba.test'),
        cookie = response.headers.get('set-cookie').split(';')[0];
      const key = randomUUID(),
        payload = {
          type: 'ADD_STOCK',
          payload: { productId: 'frazada', warehouseId: 'acopio-amanecer', quantity: 1, cap: null },
        };
      const command = async (value) =>
        fetch(`${base}/api/action`, {
          method: 'POST',
          headers: {
            Cookie: cookie,
            Origin: origin,
            'Content-Type': 'application/json',
            'X-Request-ID': key,
          },
          body: JSON.stringify(value),
        });
      assert.equal((await command(payload)).status, 200);
      assert.equal(
        (await command({ ...payload, payload: { ...payload.payload, quantity: 2 } })).status,
        409,
      );
      const store = openStore(dir);
      try {
        assert.deepEqual(store.read().users, d.users);
        assert.equal(store.accounts().filter((a) => a.active).length, 3);
      } finally {
        store.close();
      }
      assert.equal(
        readAccounts(join(dir, 'accounts.json'), d.users).filter((u) => u.active).length,
        3,
      );
    },
  );
  await t.test('intentos fallidos repetidos reciben límite con tiempo de reintento', async () => {
    for (let i = 0; i < 8; i++)
      assert.equal((await login('bri@prueba.test', 'incorrecta')).status, 401);
    const limited = await login('bri@prueba.test', 'incorrecta');
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  });
});
