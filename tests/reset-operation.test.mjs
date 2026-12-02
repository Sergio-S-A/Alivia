import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanUsernameState } from '../apps/api/src/clean-start.mjs';
import { activateAdministrator, registerIdentity } from '../apps/api/src/communities.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import { inspectReset, prepareReset, applyReset } from '../apps/api/src/reset-operation.mjs';
import { validPassword } from '../apps/api/src/auth.mjs';

test('reinicio prepara respaldo restaurable y conserva solo al superadmin con su identidad y contraseña', async () => {
  const root = mkdtempSync(join(tmpdir(), 'alivia-reset-')),
    dir = join(root, 'operation');
  const { state, token } = cleanUsernameState('admin_anterior'),
    password = 'Clave-sintetica-que-se-conserva!';
  const { mkdirSync } = await import('node:fs');
  mkdirSync(dir);
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  let store = openStore(dir);
  const admin = store.enroll((d) =>
    activateAdministrator(d, { token, name: 'Administrador sintético', password }),
  ).user.id;
  store.enroll((d) =>
    registerIdentity(d, {
      name: 'Persona sintética',
      username: 'retirada',
      accessType: 'COM',
      password,
    }),
  );
  const before = store.read(),
    credential = store.credential(admin);
  assert.equal(inspectReset(dir, 'super_admin').current.users, 2);
  const prepared = await prepareReset(
    dir,
    'super_admin',
    'prueba-autorizada',
    join(root, 'prepared'),
  );
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.credential(admin), credential);
  store.close();
  const result = applyReset(prepared, join(root, 'archived'));
  assert.equal(result.users, 1);
  assert.ok(existsSync(join(root, 'archived', 'ARCHIVADA.txt')));
  assert.ok(existsSync(prepared.backup + '.manifest.json'));
  store = openStore(dir, { allowCreate: false });
  try {
    const next = store.read();
    assert.notEqual(next.operationId, before.operationId);
    assert.equal(typeof next.operationId, 'string');
    assert.equal(next.users.length, 1);
    assert.equal(next.users[0].id, admin);
    assert.equal(next.users[0].name, before.users[0].name);
    assert.equal(next.loginAliases.length, 1);
    assert.equal(next.loginAliases[0].username, 'super_admin');
    assert.equal(next.bootstrap, undefined);
    assert.deepEqual(next.products, before.products);
    for (const key of [
      'communes',
      'centers',
      'memberships',
      'admissions',
      'invitations',
      'ngos',
      'ngoAdmissions',
      'ngoMemberships',
      'ngoInvitations',
      'warehouses',
      'requests',
      'dispatches',
      'receipts',
      'lots',
    ])
      assert.equal(next[key].length, 0, key);
    assert.equal(store.credential(admin).passwordHash, credential.passwordHash);
    assert.equal(store.credential(admin).salt, credential.salt);
    assert.equal(validPassword({ ...next.users[0], ...store.credential(admin) }, password), true);
  } finally {
    store.close();
  }
  const archived = openStore(join(root, 'archived'), { allowCreate: false });
  try {
    assert.deepEqual(archived.read(), before);
    assert.deepEqual(archived.credential(admin), credential);
  } finally {
    archived.close();
  }
});

test('reinicio rechaza una base que cambió después del respaldo y no sobrescribe carpetas', async () => {
  const root = mkdtempSync(join(tmpdir(), 'alivia-reset-drift-')),
    dir = join(root, 'operation');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(dir);
  const { state, token } = cleanUsernameState('super_admin');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const store = openStore(dir);
  store.enroll((d) =>
    activateAdministrator(d, {
      token,
      name: 'Admin sintético',
      password: 'Credencial-sintetica-para-reinicio!',
    }),
  );
  try {
    const prepared = await prepareReset(
      dir,
      'super_admin',
      'prueba-autorizada',
      join(root, 'prepared'),
    );
    store.update((d) => {
      d.users[0].name = 'Nombre actualizado después del respaldo';
    });
    assert.throws(() => applyReset(prepared, join(root, 'archived')), /cambió después/);
    assert.equal(store.read().users[0].name, 'Nombre actualizado después del respaldo');
    assert.equal(existsSync(join(root, 'archived')), false);
    await assert.rejects(
      () => prepareReset(dir, 'super_admin', 'prueba', join(root, 'prepared')),
      /ya existe/,
    );
  } finally {
    store.close();
  }
});
