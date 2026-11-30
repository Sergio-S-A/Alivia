import test from 'node:test';
import assert from 'node:assert/strict';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';

const { receiptStatus, receiptTitle, contributionErrors, contributionSignature, preparationSignature, adjustmentMinimum } = await import(clientModuleUrl(new URL('../src/ngo-workflow.ts', import.meta.url)));
const { lockScroll } = await import(clientModuleUrl(new URL('../src/scroll-lock.ts', import.meta.url)));

function workspace(f, path) {
  const d = f.store.read(), user = d.users.find(u => u.id === f.ngo);
  return projectWorkspace(d, user, workspaceLocation(path, user), 'test');
}

test('ONG distingue un conteo parcial de una recepción final conservando acumulados y estado real', () => {
  const f = emergencyFixture();
  try {
    const dispatch = f.authorize(f.accept(f.request(f.create(), 4)));
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Prueba aislada', location: 'Origen de regresión' });
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true }); f.run(f.brigade, 'ARRIVE', { id: dispatch });
    const lines = quantity => [{ productId: 'frazada', conforming: quantity, damaged: 0, missing: 0, wrong: 0, reason: '' }];
    f.run(f.representative, 'RECEIVE', { id: dispatch, final: false, lines: lines(1) });
    let data = workspace(f, `/ong/despachos/${dispatch}`), receipt = data.receipts[0];
    assert.equal(receiptStatus(receipt), 'RECEPCION_PARCIAL'); assert.equal(receiptTitle(receipt), 'Recepción en curso');
    assert.equal(receipt.lines[0].conforming, 1); assert.equal(data.dispatches[0].state, 'LLEGADA_REGISTRADA');
    f.run(f.representative, 'RECEIVE', { id: dispatch, version: receipt.version, final: true, lines: lines(3) });
    data = workspace(f, `/ong/despachos/${dispatch}`); receipt = data.receipts[0];
    assert.equal(receiptTitle(receipt), 'Recepción finalizada'); assert.equal(receiptStatus(receipt), 'CONFORME');
    assert.equal(receipt.lines[0].conforming, 4); assert.equal(receipt.lines.length, 1);
  } finally { f.store.close(); }
});

test('la revisión de aporte detecta disponibilidad, demanda y versión sin sobrescribir cantidades editadas', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 8), id = f.store.read().proposals.find(p => p.requestId === request).id;
    const data = workspace(f, `/ong/propuestas/${id}`), proposal = data.proposals.find(p => p.id === id), lines = [{ productId: 'frazada', quantity: 7 }];
    const before = structuredClone(lines), signature = contributionSignature(data, proposal);
    assert.deepEqual(contributionErrors(data, proposal, lines), {});
    const availability = structuredClone(data); availability.warehouseStock.find(s => s.productId === 'frazada' && s.warehouseId === proposal.warehouseId).available = 3;
    assert.notEqual(contributionSignature(availability, proposal), signature);
    assert.ok(contributionErrors(availability, proposal, lines)['lines.0.quantity']);
    const demand = structuredClone(data); demand.requests.find(r => r.id === request).balance[0].unassigned = 2;
    assert.notEqual(contributionSignature(demand, proposal), signature);
    assert.ok(contributionErrors(demand, proposal, lines)['lines.0.quantity']);
    const version = structuredClone(data); version.requests.find(r => r.id === request).version++;
    assert.notEqual(contributionSignature(version, proposal), signature);
    assert.ok(contributionErrors(data, proposal, [{ productId: 'agua', quantity: 1 }]).lines);
    assert.deepEqual(lines, before);
  } finally { f.store.close(); }
});

test('cambios de carga o lotes afectados requieren confirmar otra vez la preparación', () => {
  const assignment = { id: 'a', warehouseId: 'w', state: 'RESERVADA', lines: [{ productId: 'agua', quantity: 5 }] };
  const original = preparationSignature(assignment);
  assert.notEqual(preparationSignature({ ...assignment, lines: [{ productId: 'agua', quantity: 4 }] }), original);
  assert.notEqual(preparationSignature({ ...assignment, issues: [{ lotId: 'l', quantity: 5 }] }), original);
  assert.notEqual(preparationSignature({ ...assignment, state: 'SALIDA_AUTORIZADA' }), original);
  assert.equal(preparationSignature({ ...assignment, unrelatedNote: 'Cambio ajeno a la preparación' }), original);
});

test('el mínimo del ajuste utiliza el lote seleccionado aunque esté fuera de la página de lotes', () => {
  const f = emergencyFixture();
  try {
    for (let i = 0; i < 23; i++) f.run(f.ngo, 'ADD_STOCK', { warehouseId: f.warehouseId, productId: 'frazada', quantity: 5, batch: `regresion-${i}` });
    const data = workspace(f, '/ong/inventario/productos/frazada');
    assert.equal(data.lots.length, 10); assert.ok(data.workspace.lotOptions.length > 20);
    const selected = data.workspace.lotOptions.find(option => !data.lots.some(lot => lot.id === option.id));
    assert.ok(selected); assert.equal(adjustmentMinimum(data.workspace.lotOptions, selected.id), -selected.physical + selected.reserved);
    f.run(f.ngo, 'ADJUST_STOCK', { id: selected.id, delta: -1, reason: 'Recuento físico de regresión aislada' });
    assert.equal(f.store.read().lots.find(lot => lot.id === selected.id).physical, selected.physical - 1);
  } finally { f.store.close(); }
});

test('Inicio mantiene el total de aportes por retomar cuando la lista de tareas está recortada', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    for (let i = 0; i < 9; i++) f.request(event, 2);
    f.store.update(d => { for (const proposal of d.proposals) if (proposal.state === 'PENDIENTE') proposal.state = 'EXPIRADA'; });
    const before = f.store.read(), data = workspace(f, '/ong/dashboard');
    assert.equal(data.workspace.summary.recoverableProposals, 9);
    assert.equal(data.workspace.tasks.proposals.length, 6);
    assert.equal(data.workspace.summary.pendingProposals, 0);
    assert.deepEqual(f.store.read(), before);
  } finally { f.store.close(); }
});

test('Inicio renderiza una reserva autorizada inutilizable aunque no queden salidas por autorizar', async () => {
  const { createServer } = await import('vite');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { fileURLToPath } = await import('node:url');
  const f = emergencyFixture(), previousLocation = globalThis.location;
  const vite = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: { alias: [{ find: /^leaflet$/, replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)) }] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    f.authorize(f.accept(f.request(f.create(), 2)));
    f.store.update(d => { for (const lot of d.lots.filter(l => l.reserved > 0)) lot.expiry = '2000-01-01'; });
    const before = f.store.read(), data = workspace(f, '/ong/dashboard');
    assert.equal(data.workspace.summary.pendingAuthorization, 0);
    assert.equal(data.workspace.summary.affectedReservations, 1);
    assert.equal(data.assignments[0].state, 'SALIDA_AUTORIZADA');
    globalThis.location = new URL('http://localhost/ong/dashboard');
    const { OngDashboard } = await vite.ssrLoadModule('/src/OngPages.tsx');
    const html = renderToStaticMarkup(createElement(OngDashboard, { data }));
    assert.match(html, /Productos por revisar/); assert.match(html, /Revisar productos/);
    assert.ok(html.indexOf('Revisar productos') < html.indexOf('Ubicación de la solicitud seleccionada'));
    assert.doesNotMatch(html, /aria-label="Ubicación de entrega"|class="location-picker"/);
    assert.match(html, /href="\/ong\/dashboard\?map=1(?:&amp;emergency=all)?"/);
    assert.ok(html.includes(`/ong/asignaciones/${data.assignments[0].id}`));
    assert.doesNotMatch(html, /No hay solicitudes ni salidas pendientes/);
    assert.deepEqual(f.store.read(), before);
  } finally {
    if (previousLocation === undefined) delete globalThis.location; else globalThis.location = previousLocation;
    await vite.close(); f.store.close();
  }
});

test('cerrar un diálogo exterior antes del interior no deja bloqueado el desplazamiento', () => {
  const body = { style: { overflow: 'auto' } }, releaseParent = lockScroll(body), releaseChild = lockScroll(body);
  assert.equal(body.style.overflow, 'hidden');
  releaseParent(); assert.equal(body.style.overflow, 'hidden');
  releaseChild(); assert.equal(body.style.overflow, 'auto');
  releaseChild(); assert.equal(body.style.overflow, 'auto');
});

test('la salida normal de un mapa ampliado dentro del diálogo conserva el bloqueo del diálogo', () => {
  const body = { style: { overflow: '' } }, releaseDialog = lockScroll(body), releaseMap = lockScroll(body);
  releaseMap(); assert.equal(body.style.overflow, 'hidden');
  releaseDialog(); assert.equal(body.style.overflow, '');
  const other = { style: { overflow: 'scroll' } }, releaseOther = lockScroll(other);
  assert.equal(body.style.overflow, ''); releaseOther(); assert.equal(other.style.overflow, 'scroll');
});
