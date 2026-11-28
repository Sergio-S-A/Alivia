import test from 'node:test';
import assert from 'node:assert/strict';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';

const { selectedRows, brigadeDashboardTasks, ngoAttentionTasks } = await import(clientModuleUrl(new URL('../src/workspace-selection.ts', import.meta.url)));
const { nextAction, proposalOutcome } = await import(clientModuleUrl(new URL('../src/operation-guidance.ts', import.meta.url)));
const { brigadeTaskLabel } = await import(clientModuleUrl(new URL('../src/dispatch-guidance.ts', import.meta.url)));

function workspace(f, userId, screen) {
  const state = f.store.read(), user = state.users.find(u => u.id === userId);
  return projectWorkspace(state, user, workspaceLocation(screen, user), 'test');
}

test('abrir o cerrar el mapa de ONG no resucita propuestas vencidas ni cambia las tareas', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 2);
    f.store.update(d => {
      const proposal = d.proposals.find(p => p.requestId === request);
      for (let i = 0; i < 3; i++) d.proposals.push({ ...structuredClone(proposal), id: `vencida-${i}`, code: `PROP-ANTERIOR-${i}`, state: 'EXPIRADA' });
    });
    f.accept(request);
    const beforeState = f.store.read();
    const compact = workspace(f, f.ngo, '/ong/dashboard');
    const expanded = workspace(f, f.ngo, '/ong/dashboard?map=1');
    const recovered = workspace(f, f.ngo, '/ong/propuestas?tab=recoverable');
    assert.equal(compact.workspace.tasks.proposals.length, 0);
    assert.equal(expanded.proposals.filter(p => p.state === 'EXPIRADA').length, 3);
    assert.deepEqual(expanded.workspace.tasks, compact.workspace.tasks);
    assert.deepEqual(expanded.workspace.summary, compact.workspace.summary);
    assert.equal(recovered.proposals.length, 0);
    assert.deepEqual(selectedRows(expanded.proposals, expanded.workspace.tasks.proposals), compact.proposals);
    assert.equal(expanded.proposals.some(p => p.recoverable), false);
    assert.deepEqual(f.store.read(), beforeState, 'las consultas no modifican operaciones');
  } finally { f.store.close(); }
});

test('la propuesta recuperable única sigue visible en tareas, con o sin mapa', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 2);
    f.store.update(d => { d.proposals.find(p => p.requestId === request).state = 'EXPIRADA'; });
    const a = workspace(f, f.ngo, '/ong/dashboard'), b = workspace(f, f.ngo, '/ong/dashboard?map=1');
    assert.equal(a.workspace.tasks.proposals.length, 1);
    assert.deepEqual(a.workspace.tasks, b.workspace.tasks);
    assert.equal(b.proposals.find(p => p.id === b.workspace.tasks.proposals[0]).recoverable, true);
    const queue = workspace(f, f.ngo, '/ong/propuestas?tab=recoverable');
    assert.equal(queue.proposals[0].recoverable, true);
  } finally { f.store.close(); }
});

test('Comunidad, ONG y DC explican el mismo aporte confirmado sin compartir inventario privado', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 8); f.accept(request);
    const screens = [[f.representative, `/comuna/solicitudes/${request}`], [f.ngo, '/ong/asignaciones'], [f.dc1, '/defensa-civil/informes']];
    for (const [userId, screen] of screens) {
      const data = workspace(f, userId, screen);
      assert.match(nextAction(data, undefined, request).action, /Preparar productos/);
      assert.equal(data.requests.find(r => r.id === request).balance[0].approved, 8);
      if (userId !== f.ngo) {
        assert.deepEqual(data.assignments, []);
        assert.deepEqual(data.lots, []);
      }
    }
  } finally { f.store.close(); }
});

test('el siguiente paso conserva comprobación de acceso, retiro, llegada y recepción separados', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 8), dispatch = f.authorize(f.accept(request));
    const current = () => workspace(f, f.brigade, `/brigada/despachos/${dispatch}`);
    let data = current(); assert.match(nextAction(data, data.dispatches[0], request).action, /Comprobar el acceso/);
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Comprobación sintética de regresión', location: 'Origen del ensayo' });
    data = current(); assert.match(nextAction(data, data.dispatches[0], request).action, /registrar el retiro/);
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
    data = current(); assert.equal(nextAction(data, data.dispatches[0], request).actor, 'Brigada');
    f.run(f.brigade, 'ARRIVE', { id: dispatch });
    data = current(); assert.equal(nextAction(data, data.dispatches[0], request).actor, 'Comunidad');
    assert.match(nextAction(data, data.dispatches[0], request).action, /confirmar recepción/);
  } finally { f.store.close(); }
});

test('el historial de brigada distingue ausencia de pendientes de ausencia de asignaciones', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), dispatch = f.authorize(f.accept(f.request(event, 8))); f.deliver(dispatch);
    let e = f.store.read().emergencies.find(e => e.id === event);
    f.run(f.admin, 'CLOSE_EMERGENCY_ASSIGNMENTS', { id: event, version: e.version, reason: 'Cierre de ensayo' });
    e = f.store.read().emergencies.find(e => e.id === event);
    f.run(f.admin, 'FINALIZE_EMERGENCY', { id: event, version: e.version, reason: 'Ensayo finalizado' });
    const data = workspace(f, f.brigade, '/brigada/dashboard');
    assert.equal(data.workspace.totals.dispatches, 1);
    assert.equal(brigadeDashboardTasks(data).length, 0);
    assert.equal(workspace(f, f.brigade, '/brigada/dashboard?emergency=active').workspace.totals.dispatches, 0);
    assert.equal(data.workspace.totals.dispatchHistory, 1);
    assert.equal(workspace(f, f.brigade, '/brigada/despachos?emergency=all').dispatches.length, 1);
  } finally { f.store.close(); }
});

test('Comunidad mantiene su lista de pendientes al cargar datos completos del mapa', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), pending = f.request(event, 2);
    const completed = f.request(event, 3); f.deliver(f.authorize(f.accept(completed)));
    const compact = workspace(f, f.representative, '/comuna/dashboard');
    const map = workspace(f, f.representative, '/comuna/dashboard?map=1');
    assert.ok(map.requests.some(r => r.id === completed));
    assert.deepEqual(selectedRows(map.requests, map.workspace.tasks.requests).map(r => r.id), [pending]);
    assert.deepEqual(selectedRows(map.requests, map.workspace.tasks.requests), selectedRows(compact.requests, compact.workspace.tasks.requests));
  } finally { f.store.close(); }
});

test('una propuesta vencida muestra su resultado mientras otro aporte se autoriza y viaja', () => {
  const f = emergencyFixture();
  try {
    const request = f.request(f.create(), 8);
    let previous;
    f.store.update(d => { const p = d.proposals.find(p => p.requestId === request); previous = 'propuesta-antigua'; d.proposals.push({ ...structuredClone(p), id: previous, code: 'PROP-ANTIGUA', state: 'EXPIRADA' }); });
    const dispatch = f.authorize(f.accept(request));
    const historical = () => { const data = workspace(f, f.ngo, `/ong/propuestas/${previous}`); return proposalOutcome(data.proposals.find(p => p.id === previous).state); };
    assert.deepEqual(historical(), { actor: '', action: 'Propuesta vencida' });
    f.run(f.brigade, 'VERIFY_ROUTE', { id: dispatch, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
    assert.deepEqual(historical(), { actor: '', action: 'Propuesta vencida' });
    const active = workspace(f, f.ngo, `/ong/despachos/${dispatch}`);
    assert.equal(nextAction(active, active.dispatches[0], request).actor, 'Brigada');
  } finally { f.store.close(); }
});

test('las primeras cuatro tareas de Comunidad conservan una necesidad Alta entre muchas pendientes', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    for (let i = 0; i < 5; i++) f.request(event, 2);
    const urgent = f.run(f.representative, 'CREATE_REQUEST', { emergencyId: event, population: 10, situation: 'Sin agua en el ensayo', justification: 'Necesidad prioritaria de prueba', duplicateReason: 'Necesidad distinta de ensayo', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'agua', quantity: 2 }] }).id;
    for (const query of ['', '?map=1']) {
      const data = workspace(f, f.representative, `/comuna/dashboard${query}`);
      const visible = selectedRows(data.requests, data.workspace.tasks.requests).slice(0, 4);
      assert.equal(data.requests.find(r => r.id === urgent).priority, 'Alta');
      assert.equal(visible[0].id, urgent);
    }
  } finally { f.store.close(); }
});

test('una incidencia antigua sigue en Inicio de ONG y Brigada aunque haya más de ocho retiros nuevos', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), interrupted = f.authorize(f.accept(f.request(event, 2)));
    f.run(f.brigade, 'DISPATCH_INCIDENT', { id: interrupted, kind: 'INTERRUPCION', reason: 'Pausa sintética del ensayo', location: 'Almacén de ensayo' });
    for (let i = 0; i < 9; i++) f.authorize(f.accept(f.request(event, 2)));
    for (const [role, screen] of [[f.brigade, '/brigada/dashboard'], [f.ngo, '/ong/dashboard']]) {
      const compact = workspace(f, role, screen), expanded = workspace(f, role, `${screen}?map=1`);
      assert.equal(compact.workspace.tasks.dispatches.length, 8);
      assert.equal(compact.workspace.tasks.dispatches[0], interrupted);
      assert.deepEqual(compact.workspace.tasks, expanded.workspace.tasks);
      assert.equal(compact.workspace.summary.incidents, 1);
    }
  } finally { f.store.close(); }
});

test('una llegada antigua por confirmar precede a nueve retiros nuevos en Inicio de Comunidad', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), arrived = f.authorize(f.accept(f.request(event, 2)));
    f.run(f.brigade, 'VERIFY_ROUTE', { id: arrived, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id: arrived, complete: true }); f.run(f.brigade, 'ARRIVE', { id: arrived });
    for (let i = 0; i < 9; i++) f.authorize(f.accept(f.request(event, 2)));
    for (const query of ['', '?map=1']) {
      const data = workspace(f, f.representative, `/comuna/dashboard${query}`);
      assert.equal(data.workspace.tasks.dispatches[0], arrived);
      assert.equal(data.workspace.summary.pendingReceipts, 1);
      assert.equal(data.workspace.tasks.dispatches.length, 8);
    }
  } finally { f.store.close(); }
});

test('una séptima propuesta Alta precede a seis normales antes del recorte de Inicio ONG', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    for (let i = 0; i < 6; i++) f.request(event, 2);
    f.run(f.ngo, 'ADD_STOCK', { warehouseId: f.warehouseId, productId: 'agua', quantity: 10, expiry: '2030-12-31' });
    const urgent = f.run(f.representative, 'CREATE_REQUEST', { emergencyId: event, population: 10, situation: 'Sin agua en ensayo', justification: 'Necesidad prioritaria sintética', duplicateReason: 'Caso distinto', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'agua', quantity: 2 }] }).id;
    const compact = workspace(f, f.ngo, '/ong/dashboard'), expanded = workspace(f, f.ngo, '/ong/dashboard?map=1');
    const visible = selectedRows(compact.proposals, compact.workspace.tasks.proposals);
    assert.equal(compact.requests.find(r => r.id === urgent).priority, 'Alta');
    assert.equal(visible[0].requestId, urgent);
    assert.equal(visible.length, 6);
    assert.deepEqual(compact.workspace.tasks, expanded.workspace.tasks);
  } finally { f.store.close(); }
});

test('un séptimo aporte afectado se conserva antes de los seis sanos en Inicio ONG', () => {
  const f = emergencyFixture();
  try {
    const event = f.create();
    for (let i = 0; i < 6; i++) f.accept(f.request(event, 2));
    f.run(f.ngo, 'ADD_STOCK', { warehouseId: f.warehouseId, productId: 'agua', quantity: 10, expiry: '2030-12-31' });
    const request = f.run(f.representative, 'CREATE_REQUEST', { emergencyId: event, population: 10, situation: 'Agua para ensayo', justification: 'Reserva independiente', duplicateReason: 'Caso distinto', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'agua', quantity: 2 }] }).id;
    const affected = f.accept(request), lot = f.store.read().lots.find(l => l.productId === 'agua');
    f.run(f.ngo, 'MARK_LOT', { id: lot.id, condition: 'DANADO', physical: 10, reason: 'Daño sintético para comprobar selección' });
    const compact = workspace(f, f.ngo, '/ong/dashboard'), expanded = workspace(f, f.ngo, '/ong/dashboard?map=1');
    assert.equal(compact.workspace.summary.affectedReservations, 1);
    assert.equal(compact.workspace.tasks.assignments[0], affected);
    assert.equal(compact.workspace.tasks.assignments.length, 6);
    assert.ok(selectedRows(expanded.assignments, expanded.workspace.tasks.assignments)[0].issues.length);
    assert.deepEqual(compact.workspace.tasks, expanded.workspace.tasks);
  } finally { f.store.close(); }
});

test('las tres tarjetas de Brigada y la alerta ONG conservan custodia pendiente tras un conteo final', () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), id = f.authorize(f.accept(f.request(event, 2)));
    f.run(f.brigade, 'VERIFY_ROUTE', { id, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id, complete: true }); f.run(f.brigade, 'ARRIVE', { id });
    f.run(f.representative, 'RECEIVE', { id, final: true, observation: '', lines: [{ productId: 'frazada', conforming: 0, damaged: 0, wrong: 0, missing: 2, reason: 'Faltantes sintéticos por conciliar' }] });
    for (let i = 0; i < 3; i++) f.authorize(f.accept(f.request(event, 2)));
    for (const query of ['', '?map=1']) {
      assert.equal(brigadeDashboardTasks(workspace(f, f.brigade, `/brigada/dashboard${query}`))[0].id, id);
      assert.ok(ngoAttentionTasks(workspace(f, f.ngo, `/ong/dashboard${query}`)).some(x => x.id === id));
    }
    f.run(f.ngo, 'RESOLVE_LOSS', { id, lines: [{ productId: 'frazada', quantity: 2 }], reason: 'Faltantes conciliados en el ensayo', location: 'Destino de ensayo' });
    assert.equal(brigadeDashboardTasks(workspace(f, f.brigade, '/brigada/dashboard?map=1')).some(x => x.id === id), false);
    assert.equal(ngoAttentionTasks(workspace(f, f.ngo, '/ong/dashboard?map=1')).some(x => x.id === id), false);
  } finally { f.store.close(); }
});

test('la brigada receptora revisa la transferencia antes de poder registrar llegada', () => {
  const f = emergencyFixture();
  try {
    const receivingUser = f.person('brigada_receptora', 'BRI', 'Brigada receptora de ensayo');
    const admission = f.run(receivingUser, 'SUBMIT_BRIGADE', { name: 'Brigada receptora de ensayo', zone: 'Sector de ensayo', contact: '999000003' });
    const receivingId = f.run(f.admin, 'REVIEW_BRIGADE', { id: admission.id, approve: true }).id;
    const id = f.authorize(f.accept(f.request(f.create(), 2)));
    f.run(f.brigade, 'VERIFY_ROUTE', { id, available: true, source: 'Comprobación del ensayo', location: 'Origen' });
    f.run(f.brigade, 'WITHDRAW', { id, complete: true });
    f.run(f.brigade, 'OFFER_HANDOFF', { id, brigadeId: receivingId, location: 'Punto de relevo de ensayo', reason: 'Relevo sintético para comprobar custodia' });
    const receiving = workspace(f, receivingUser, '/brigada/dashboard');
    const task = brigadeDashboardTasks(receiving)[0];
    assert.equal(task.id, id); assert.notEqual(task.brigadeId, receiving.user.entityId);
    assert.equal(brigadeTaskLabel(receiving, task), 'Revisar transferencia');
    const before = f.store.read();
    assert.throws(() => f.run(receivingUser, 'ARRIVE', { id }), e => e.status === 404);
    assert.deepEqual(f.store.read(), before);
    f.run(receivingUser, 'ACCEPT_HANDOFF', { id, location: 'Punto de relevo de ensayo', reason: 'Carga comprobada en el relevo sintético' });
    const accepted = workspace(f, receivingUser, '/brigada/dashboard');
    assert.equal(brigadeDashboardTasks(accepted)[0].brigadeId, receivingId);
    assert.equal(brigadeTaskLabel(accepted, brigadeDashboardTasks(accepted)[0]), 'Registrar llegada');
  } finally { f.store.close(); }
});

test('recuperar un simulacro lleva al superadmin a su ficha y no concede navegación operativa a DC', async () => {
  const { recoveredDestination } = await import(clientModuleUrl(new URL('../src/command-recovery.ts', import.meta.url)));
  assert.equal(recoveredDestination('CREATE_EMERGENCY', { id: 'simulacro' }, 'ADMIN'), '/admin/emergencias/simulacro');
  assert.equal(recoveredDestination('CREATE_EMERGENCY', { id: 'simulacro' }, 'DC'), undefined);
  assert.equal(recoveredDestination('CREATE_REQUEST', { id: 'solicitud' }, 'COM'), '/comuna/solicitudes/solicitud');
  assert.equal(recoveredDestination('CREATE_REQUEST', { id: 'solicitud' }, 'ONG'), undefined);
});

test('los enlaces operativos conservan el contexto visible sin seleccionar un evento global', async t => {
  const { emergencyLink } = await import(clientModuleUrl(new URL('../src/emergency-context.ts', import.meta.url)));
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'location', previous); else delete globalThis.location; });
  Object.defineProperty(globalThis, 'location', { value: new URL('http://localhost/comuna/dashboard'), configurable: true });
  assert.equal(emergencyLink('/comuna/recepciones'), '/comuna/recepciones?emergency=all');
  assert.equal(emergencyLink('/comuna/solicitudes?emergency=all'), '/comuna/solicitudes?emergency=all');
  assert.equal(emergencyLink('/ong/dashboard'), '/ong/dashboard');
  Object.defineProperty(globalThis, 'location', { value: new URL('http://localhost/comuna/recepciones?emergency=evento-b'), configurable: true });
  assert.equal(emergencyLink('/comuna/recepciones/entrega'), '/comuna/recepciones/entrega?emergency=evento-b');
});
