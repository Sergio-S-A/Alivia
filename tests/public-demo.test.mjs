import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preparePublicDemo, publicDemoUsernames } from '../apps/api/src/public-demo.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import { validPassword } from '../apps/api/src/auth.mjs';
import { initializeInstallation } from '../apps/api/src/installation.mjs';

test('datos locales de prueba: once usuarios admitidos, acceso por perfil y traslado listo para probar', () => {
  const directory = join(mkdtempSync(join(tmpdir(), 'alivia-public-demo-')), 'demo');
  assert.deepEqual(preparePublicDemo(directory), { created: true, users: 11 });
  const store = openStore(directory, { allowCreate: false });
  try {
    const state = store.read();
    assert.equal(state.trainingWorkspace, true);
    assert.equal(state.publicDemoVersion, 1);
    assert.equal(Boolean(state.bootstrap), false);
    assert.equal(state.users.length, 11);
    assert.ok(state.users.every((user) => user.active && user.role !== 'PENDING'));
    for (const [accessType, username] of Object.entries(publicDemoUsernames)) {
      const alias = state.loginAliases.find(
        (row) => row.accessType === accessType && row.username === username,
      );
      const user = state.users.find((row) => row.id === alias.userId);
      assert.equal(user.role, accessType);
      assert.equal(validPassword({ ...user, ...store.credential(user.id) }, '123'), true);
    }
    for (const table of ['admissions', 'ngoAdmissions', 'brigadeAdmissions'])
      assert.ok(state[table].every((row) => row.state === 'APPROVED'));
    assert.equal(state.dispatches.length, 1);
    assert.equal(state.dispatches[0].state, 'AUTORIZADO');
    assert.equal(store.integrity().ok, true);
    store.update((d) => {
      d.users.find((user) => user.role === 'ADMIN').name = 'Cambio de prueba que debe conservarse';
    });
  } finally {
    store.close();
  }
  assert.deepEqual(preparePublicDemo(directory), { created: false, users: 11 });
  const restarted = openStore(directory, { allowCreate: false });
  try {
    assert.equal(
      restarted.read().users.find((user) => user.role === 'ADMIN').name,
      'Cambio de prueba que debe conservarse',
    );
  } finally {
    restarted.close();
  }
});

test('demo pública: rechaza una carpeta ajena y una instalación operativa sin reemplazarlas', () => {
  const parent = mkdtempSync(join(tmpdir(), 'alivia-preserve-demo-'));
  writeFileSync(join(parent, 'nota.txt'), 'conservar');
  assert.throws(() => preparePublicDemo(parent), /ya existe sin una base válida/);
  assert.equal(readFileSync(join(parent, 'nota.txt'), 'utf8'), 'conservar');
  const operation = join(parent, 'operation');
  initializeInstallation(operation, 'admin_original');
  const before = readFileSync(join(operation, 'configuracion-inicial.txt'), 'utf8');
  const database = join(operation, 'state.sqlite');
  const originalBytes = readFileSync(database);
  assert.throws(() => preparePublicDemo(operation), /no pertenece a la demostración pública/);
  assert.equal(readFileSync(join(operation, 'configuracion-inicial.txt'), 'utf8'), before);
  assert.ok(readFileSync(database).equals(originalBytes));
});
