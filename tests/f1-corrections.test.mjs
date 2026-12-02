import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanUsernameState } from '../apps/api/src/clean-start.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { operationalFixture } from './helpers/operational-fixture.mjs';

test('simulacro limpio reserva solo el superadmin y no inventa actores, centros, existencias o peligros', () => {
  const { state } = cleanUsernameState('admin_ensayo', { trainingWorkspace: true });
  assert.equal(state.trainingWorkspace, true);
  assert.equal(state.users.length, 1);
  assert.equal(state.users[0].active, false);
  for (const key of [
    'communes',
    'centers',
    'ngos',
    'brigades',
    'warehouses',
    'lots',
    'requests',
    'emergencies',
    'dispatches',
  ])
    assert.deepEqual(state[key], []);
  assert.equal(state.simulatedOperations, false);
  assert.equal(state.graph.nodes.length, 0);
  assert.equal(cleanUsernameState('admin_habitual').state.trainingWorkspace, false);
});

test('la siguiente acción exige comprobación vigente aunque exista un trazado de referencia', () => {
  const f = operationalFixture();
  try {
    const event = f.create(),
      request = f.request(event, 8),
      assignment = f.accept(request),
      dispatch = f.authorize(assignment);
    const required = () => {
      const state = f.store.read(),
        actor = state.users.find((u) => u.id === f.brigade);
      return projectWorkspace(
        state,
        actor,
        workspaceLocation(`/brigada/despachos/${dispatch}`, actor),
        'test',
      ).dispatches[0].routeVerificationRequired;
    };
    assert.equal(required(), true);
    f.run(f.brigade, 'VERIFY_ROUTE', {
      id: dispatch,
      available: true,
      source: 'Comprobación sintética',
      location: 'Origen del ensayo',
    });
    assert.equal(required(), false);
    f.store.update((d) => {
      d.dispatches[0].routeVerification.at = new Date(Date.now() - 61 * 60000).toISOString();
    });
    assert.equal(required(), true);
  } finally {
    f.store.close();
  }
});
