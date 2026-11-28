import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanUsernameState } from '../server/clean-start.mjs';
import { view } from '../server/model.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { recoverableProposals } from '../server/proposal-recovery.mjs';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';

test('simulacro limpio reserva solo el superadmin y no inventa actores, centros, existencias o peligros', () => {
  const { state } = cleanUsernameState('admin_ensayo', { trainingWorkspace: true });
  assert.equal(state.trainingWorkspace, true);
  assert.equal(state.users.length, 1); assert.equal(state.users[0].active, false);
  for (const key of ['communes','centers','ngos','brigades','warehouses','lots','requests','emergencies','dispatches']) assert.deepEqual(state[key], []);
  assert.equal(state.simulatedOperations, false); assert.equal(state.graph.nodes.length, 0);
  assert.equal(cleanUsernameState('admin_habitual').state.trainingWorkspace, false);
});

test('propuestas por retomar aparecen una vez, requieren saldo sin asignar y disponibilidad actual', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 2);
    f.store.update(d => {
      const first = d.proposals.find(p => p.requestId === request); first.state = 'EXPIRADA';
      d.proposals.push({ ...structuredClone(first), id: 'segunda-version', code: 'PROP-REINTENTO' });
    });
    const state = f.store.read(), actor = state.users.find(u => u.id === f.ngo), data = view(state, actor);
    assert.deepEqual(recoverableProposals(data).map(p => p.id), ['segunda-version']);
    const dashboard = projectWorkspace(state, actor, workspaceLocation('/ong/dashboard', actor), 'test');
    assert.equal(dashboard.proposals.some(p => p.id === 'segunda-version'), true);
    const queue = projectWorkspace(state, actor, workspaceLocation('/ong/propuestas?tab=recoverable', actor), 'test');
    assert.deepEqual(queue.proposals.map(p => p.id), ['segunda-version']);
    assert.equal(recoverableProposals({ ...data, warehouses: data.warehouses.map(w => ({ ...w, active: false })) }).length, 0);
    assert.equal(recoverableProposals({ ...data, warehouseStock: data.warehouseStock.map(s => ({ ...s, available: 0 })) }).length, 0);
    assert.equal(recoverableProposals({ ...data, emergencies: data.emergencies.map(e => ({ ...e, state: 'FINALIZADA' })) }).length, 0);
    assert.equal(recoverableProposals({ ...data, requests: data.requests.map(r => ({ ...r, balance: r.balance.map(b => ({ ...b, unassigned: 0 })) })) }).length, 0);
  } finally { f.store.close(); }
});

test('la siguiente acción exige comprobación vigente aunque exista un trazado de referencia', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 8), assignment = f.accept(request), dispatch = f.authorize(assignment);
    const required = () => { const state = f.store.read(), actor = state.users.find(u => u.id === f.brigade); return projectWorkspace(state, actor, workspaceLocation(`/brigada/despachos/${dispatch}`, actor), 'test').dispatches[0].routeVerificationRequired; };
    assert.equal(required(), true);
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Comprobación sintética', location: 'Origen del ensayo' });
    assert.equal(required(), false);
    f.store.update(d => { d.dispatches[0].routeVerification.at = new Date(Date.now() - 61 * 60000).toISOString(); });
    assert.equal(required(), true);
  } finally { f.store.close(); }
});
