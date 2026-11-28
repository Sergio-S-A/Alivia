import test from 'node:test';
import assert from 'node:assert/strict';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { simulationProgress } from '../server/simulation-progress.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
const { nextAction } = await import(clientModuleUrl(new URL('../src/operation-guidance.ts', import.meta.url)));
const { simulationText } = await import(clientModuleUrl(new URL('../src/simulation-profile.ts', import.meta.url)));
const areaPayload = area => Object.fromEntries(['countryCode', 'departmentCode', 'provinceCode', 'districtCode', 'catalogVersion'].map(key => [key, area[key]]));
const workspace = (f, userId, path) => { const d = f.store.read(), user = d.users.find(u => u.id === userId); return projectWorkspace(d, user, workspaceLocation(path, user), 'test'); };

function partialContribution(f, request, quantity) {
  const p = f.store.read().proposals.find(p => p.requestId === request && p.state === 'PENDIENTE');
  return f.run(f.ngo, 'DECIDE_PROPOSAL', { id: p.id, lines: p.lines.map(l => ({ ...l, quantity })) }).id;
}

test('simulacro muestra estado derivado y etapas de la solicitud hasta atención completa', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 8);
    const progress = () => { const d = f.store.read(); return simulationProgress(d, d.users.find(u => u.id === f.admin), d.emergencies.find(e => e.id === event)).operations.find(r => r.id === request); };
    assert.equal(progress().state, 'PRESENTADA');
    const first = partialContribution(f, request, 4);
    assert.equal(progress().state, 'EN_ATENCION'); assert.equal(progress().preparing, 1);
    const dispatch = f.authorize(first); assert.equal(progress().pickup, 1);
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true }); assert.equal(progress().transit, 1);
    f.run(f.brigade, 'ARRIVE', { id: dispatch }); assert.equal(progress().receiptPending, 1);
    f.run(f.representative, 'RECEIVE', { id: dispatch, final: true, lines: [{ productId: 'frazada', conforming: 4, damaged: 0, wrong: 0, missing: 0, reason: '' }] });
    assert.equal(progress().state, 'PARCIAL'); assert.equal(progress().receiptPending, 0);
    const prior = f.store.read().proposals.find(p => p.requestId === request);
    f.run(f.ngo, 'RECONSIDER_PROPOSAL', { id: prior.id, reason: 'Continuar atención del saldo en el ensayo' });
    f.deliver(f.authorize(f.accept(request)));
    assert.equal(progress().state, 'ATENDIDA');
  } finally { f.store.close(); }
});

test('ayuda pendiente conserva recepción final conforme y orienta el saldo hacia ONG', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 8), dispatch = f.authorize(partialContribution(f, request, 4)); f.deliver(dispatch);
    const data = workspace(f, f.dc1, `/defensa-civil/brechas?detailZone=${f.communeId}`);
    assert.equal(data.receipts.find(r => r.dispatchId === dispatch).final, true);
    assert.equal(data.receipts.some(r => r.evidence || r.evidenceUrl), false);
    const pendingDispatch = data.dispatches.find(x => x.requestId === request && !data.receipts.some(r => r.dispatchId === x.id && r.final !== false));
    assert.equal(pendingDispatch, undefined);
    assert.equal(nextAction(data, pendingDispatch, request).actor, 'ONG');
    assert.match(nextAction(data, pendingDispatch, request).action, /saldo pendiente/);
    assert.deepEqual(data.assignments, []); assert.deepEqual(data.lots, []);
    assert.equal(data.requests.find(r => r.id === request).balance[0].received, 4);
  } finally { f.store.close(); }
});

test('seguimiento de ensayo solo se envía a su superadmin y no expone lotes ni crea datos', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(); f.accept(f.request(event, 2));
    const before = f.store.read();
    const admin = workspace(f, f.admin, `/admin/emergencias/${event}`);
    assert.ok(admin.emergencies[0].progress); assert.deepEqual(admin.lots, []);
    const dc = workspace(f, f.dc1, `/defensa-civil/emergencias/${event}`);
    assert.equal(dc.emergencies[0].progress, undefined);
    assert.equal(simulationProgress({ ...before, trainingWorkspace: false }, before.users.find(u => u.id === f.admin), before.emergencies[0]), null);
    assert.deepEqual(f.store.read(), before);
  } finally { f.store.close(); }
});

test('participante se filtra antes de paginar las operaciones del ejercicio', () => {
  const f = emergencyFixture();
  try {
    const person = f.person('comunidad_segunda', 'COM', 'Representante segundo de ensayo');
    const first = f.store.read().communes[0];
    const admission = f.run(person, 'SUBMIT_COMMUNITY', { name: 'Segunda comunidad de ensayo', zone: 'Sector de prueba', population: null, administrativeArea: areaPayload(first.administrativeArea), position: first.position, reference: 'Referencia sintética', locationConfirmed: true });
    const second = f.run(f.admin, 'REVIEW_ADMISSION', { id: admission.id, approve: true }).id;
    const event = f.create({ communityIds: [f.communeId, second] });
    for (let i = 0; i < 21; i++) f.request(event, 1);
    const request = f.run(person, 'CREATE_REQUEST', { emergencyId: event, population: 2, situation: 'Caso de ensayo', justification: 'Caso de ensayo', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'frazada', quantity: 1 }] }).id;
    const data = workspace(f, f.admin, `/admin/emergencias/${event}?community=${second}`);
    const progress = data.emergencies.find(e => e.id === event).progress;
    assert.equal(progress.selectedCommunityId, second);
    assert.deepEqual(progress.operations.map(r => r.id), [request]);
    assert.equal(data.workspace.pagination.simulationOperations.total, 1);
    assert.throws(() => workspace(f, f.admin, `/admin/emergencias/${event}?community=ajena`), e => e.status === 404);
  } finally { f.store.close(); }
});

test('edición de comunidad conserva destinos históricos y permite mantener ubicación confirmada', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 2), before = f.store.read(), c = before.communes[0];
    f.run(f.representative, 'UPDATE_COMMUNITY', { version: c.version, name: 'Nombre corregido de ensayo', zone: c.locality ?? c.zone, population: c.population, position: c.position, reference: c.geography.reference, locationConfirmed: true, administrativeArea: areaPayload(c.administrativeArea) });
    const after = f.store.read(); assert.equal(after.communes[0].name, 'Nombre corregido de ensayo');
    assert.deepEqual(after.requests.find(r => r.id === request).destination, before.requests.find(r => r.id === request).destination);
  } finally { f.store.close(); }
});

test('texto automático del ejercicio no inventa afectación, participantes, fuente ni coordenadas', () => {
  assert.deepEqual(simulationText({ name: '', description: '', hazardType: 'SISMO', scope: { level: 'COUNTRY', countryCode: 'PE', label: 'Perú' } }, { SISMO: 'Sismo' }), { name: 'Simulacro de sismo', description: 'Ejercicio de sismo. Ámbito: Perú.' });
  assert.deepEqual(simulationText({ name: ' Caso propio ', description: ' Situación del ensayo ', hazardType: 'SISMO', scope: {} }, { SISMO: 'Sismo' }), { name: 'Caso propio', description: 'Situación del ensayo' });
});
