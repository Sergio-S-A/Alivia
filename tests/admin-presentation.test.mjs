import test from 'node:test';
import assert from 'node:assert/strict';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
const { participantActivity } = await import(clientModuleUrl(new URL('../src/simulation-activity.ts', import.meta.url)));

function progress(f, event, query = '') {
  const scope = f.store.read(), admin = scope.users.find(u => u.id === f.admin);
  return projectWorkspace(scope, admin, workspaceLocation(`/admin/emergencias/${event}${query}`, admin), 'test').emergencies.find(e => e.id === event).progress;
}

test('mapa de simulacro distingue cero actividad, atención y ayuda recibida con datos derivados', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    assert.equal(participantActivity(progress(f, event).communities[0].summary).key, 'idle');
    const request = f.request(event, 8);
    assert.equal(participantActivity(progress(f, event).communities[0].summary).key, 'active');
    const dispatch = f.authorize(f.accept(request)); f.deliver(dispatch);
    const summary = progress(f, event).communities[0].summary;
    assert.equal(summary.requests, 1); assert.equal(summary.fulfilled, 1);
    assert.equal(summary.pendingOperations, 0); assert.equal(participantActivity(summary).key, 'completed');
    assert.equal(summary.incidents, 0);
  } finally { f.store.close(); }
});

test('resumen comunitario del mapa no cambia al paginar sus operaciones', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    for (let i = 0; i < 21; i++) f.request(event, 1);
    const first = progress(f, event), second = progress(f, event, '?simulationOperationsPage=2'), third = progress(f, event, '?simulationOperationsPage=3');
    assert.equal(first.operations.length, 10); assert.equal(second.operations.length, 10); assert.equal(third.operations.length, 1);
    assert.equal(first.communities[0].summary.requests, 21);
    assert.deepEqual(first.communities, second.communities);
  } finally { f.store.close(); }
});

test('incidencia conciliada no mantiene el mapa en alerta ni oculta una necesidad pendiente', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), id = f.authorize(f.accept(f.request(event, 2)));
    f.run(f.brigade, 'VERIFY_ROUTE', { id, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id, complete: true }); f.run(f.brigade, 'ARRIVE', { id });
    f.run(f.representative, 'RECEIVE', { id, final: true, lines: [{ productId: 'frazada', conforming: 0, damaged: 0, wrong: 0, missing: 2, reason: 'Faltantes del ensayo' }] });
    assert.equal(participantActivity(progress(f, event).communities[0].summary).key, 'incident');
    f.run(f.ngo, 'RESOLVE_LOSS', { id, lines: [{ productId: 'frazada', quantity: 2 }], reason: 'Conciliación sintética', location: 'Destino' });
    const summary = progress(f, event).communities[0].summary;
    assert.equal(summary.incidents, 0);
    assert.equal(participantActivity(summary).key, 'active');
    assert.equal(summary.fulfilled, 0);
  } finally { f.store.close(); }
});

test('cobertura completa con operaciones pendientes no se presenta como ejercicio completado', () => {
  const summary = { requests: 1, fulfilled: 1, unassigned: 0, preparing: 0, pickup: 0, transit: 0, receiptPending: 0, incidents: 0, pendingOperations: 1 };
  assert.equal(participantActivity(summary).key, 'active');
  assert.equal(participantActivity({ ...summary, pendingOperations: 0 }).label, 'Ayuda recibida');
});

test('reposición recibida no pinta verde mientras el traslado anterior conserve faltantes bajo custodia', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 10);
    const proposal = f.store.read().proposals.find(p => p.requestId === request && p.state === 'PENDIENTE');
    const assignment = f.run(f.ngo, 'DECIDE_PROPOSAL', { id: proposal.id, lines: [{ productId: 'frazada', quantity: 8 }] }).id;
    const id = f.authorize(assignment);
    f.run(f.brigade, 'VERIFY_ROUTE', { id, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id, complete: true }); f.run(f.brigade, 'ARRIVE', { id });
    f.run(f.representative, 'RECEIVE', { id, final: true, lines: [{ productId: 'frazada', conforming: 6, damaged: 0, wrong: 0, missing: 2, reason: 'Faltantes del ensayo' }] });
    const receipt = f.store.read().receipts.find(r => r.dispatchId === id);
    f.run(f.representative, 'AUTHORIZE_REPLACEMENT', { id: receipt.id, version: receipt.version, reason: 'Reponer diferencias del ensayo' });
    f.run(f.ngo, 'RECONSIDER_PROPOSAL', { id: proposal.id, reason: 'Completar saldo y reposición del ensayo' });
    f.deliver(f.authorize(f.accept(request)));
    const before = progress(f, event).communities[0].summary;
    assert.equal(before.fulfilled, 1); assert.equal(before.incidents, 1);
    assert.equal(participantActivity(before).key, 'incident');
    f.run(f.ngo, 'RESOLVE_LOSS', { id, lines: [{ productId: 'frazada', quantity: 2 }], reason: 'Pérdida comprobada del ensayo', location: 'Destino' });
    const after = progress(f, event).communities[0].summary;
    assert.equal(after.fulfilled, 1); assert.equal(after.pendingOperations, 0); assert.equal(after.incidents, 0);
    assert.equal(participantActivity(after).key, 'completed');
  } finally { f.store.close(); }
});
