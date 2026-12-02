import test from 'node:test';
import assert from 'node:assert/strict';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { operationalFixture } from './helpers/operational-fixture.mjs';

function home(f, context) {
  const state = f.store.read(),
    user = state.users.find((u) => u.id === f.representative);
  return projectWorkspace(
    state,
    user,
    workspaceLocation(`/comuna/dashboard?emergency=${context}`, user),
    'test',
  );
}

test('la pantalla principal conserva perfil, puntos y membresías incluso con enlaces antiguos', () => {
  const f = operationalFixture();
  try {
    const event = f.create();
    const commune = f.store.read().communes.find((c) => c.id === f.communeId);
    const center = f.run(f.representative, 'SAVE_CENTER', {
      name: 'Punto de regresión',
      function: 'Recepción',
      position: commune.position,
      reference: 'Ubicación de la comunidad de prueba',
      locationConfirmed: true,
    }).id;
    f.request(event, 2);
    const before = f.store.read();
    for (const context of ['all', 'open', 'none', event]) {
      const data = home(f, context);
      const profile = data.communes.find((c) => c.id === f.communeId);
      assert.ok(profile);
      for (const key of [
        'name',
        'version',
        'population',
        'position',
        'reference',
        'administrativeArea',
      ])
        assert.deepEqual(profile[key], commune[key]);
      assert.equal(data.centers[0].id, center);
      assert.equal(data.memberships[0].communeId, f.communeId);
      assert.equal(data.user.communityRole, 'REPRESENTATIVE');
      assert.ok(data.user.permissions.includes('requests'));
      assert.equal(data.workspace.summary.requests, 1);
    }
    assert.deepEqual(
      f.store.read(),
      before,
      'consultar el perfil y los avisos no ejecuta operaciones',
    );
  } finally {
    f.store.close();
  }
});

test('los avisos de la pantalla principal cuentan todas las llegadas aunque los datos de tareas estén recortados', () => {
  const f = operationalFixture();
  try {
    const event = f.create();
    for (let i = 0; i < 9; i++) {
      const dispatch = f.authorize(f.accept(f.request(event, 2)));
      f.run(f.brigade, 'VERIFY_ROUTE', {
        id: dispatch,
        available: true,
        source: 'Regresión aislada',
        location: 'Origen de prueba',
      });
      f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
      f.run(f.brigade, 'ARRIVE', { id: dispatch });
    }
    const before = f.store.read(),
      data = home(f, event);
    assert.equal(data.workspace.summary.pendingReceipts, 9);
    assert.equal(data.workspace.summary.requests - data.workspace.summary.fulfilled, 9);
    assert.equal(data.dispatches.length, 8);
    assert.equal(data.workspace.tasks.requests.length, 6);
    assert.deepEqual(f.store.read(), before);
  } finally {
    f.store.close();
  }
});
