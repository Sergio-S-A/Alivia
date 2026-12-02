import { supportPayload } from './helpers/operation-inputs.mjs';
import { prepareAndClaim } from './helpers/prepare-and-claim.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed } from '../apps/api/src/seed.mjs';
import {
  execute,
  balance,
  stock,
  suggestedRoute,
  finalizeEmergency,
  validateState,
  view,
} from '../apps/api/src/model.mjs';

const baseline = createSeed();
export function fresh() {
  const d = structuredClone(baseline);
  for (const key of [
    'requests',
    'proposals',
    'assignments',
    'dispatches',
    'receipts',
    'reports',
    'audit',
    'processedEvents',
  ])
    d[key] = [];
  d.responses = {};
  d.commands = {};
  d.inventoryRevision = 0;
  d.lots.forEach((l) => {
    l.physical = 0;
    l.reserved = 0;
  });
  const lot = d.lots.find((l) => l.ngoId === 'ong-amanecer' && l.productId === 'kit-alimentario');
  lot.physical = 100;
  return d;
}
function session(d = fresh()) {
  return {
    get d() {
      return d;
    },
    run(entity, type, body) {
      const next = structuredClone(d),
        user = next.users.find((u) => u.entityId === entity);
      const result = execute(next, user, type, body);
      validateState(next);
      d = next;
      return result;
    },
  };
}
const com = 'catacaos',
  ong = 'ong-amanecer',
  bri = 'brigada-norte';
function request(s, quantity = 100, commune = com) {
  return s.run(commune, 'CREATE_REQUEST', {
    population: 80,
    situation: 'Situación ficticia.',
    justification: 'Ayuda urgente.',
    duplicateReason: 'Necesidad adicional expresamente separada para esta prueba',
    lines: [{ productId: 'kit-alimentario', quantity }],
  }).id;
}
function approve(s, requestId, quantity, entity = ong) {
  const warehouse = s.d.warehouses.find((row) => row.ngoId === entity);
  return s.run(
    entity,
    'COMMIT_SUPPORT',
    supportPayload(s.d, requestId, warehouse.id, [{ productId: 'kit-alimentario', quantity }]),
  ).id;
}

test('una necesidad no reserva stock y varias ONG aportan directamente', () => {
  const d = fresh();
  d.lots.find((l) => l.ngoId === 'ong-puente' && l.productId === 'kit-alimentario').physical = 50;
  const s = session(d),
    requestId = request(s, 120);
  assert.deepEqual(s.d.proposals, []);
  assert.equal(stock(s.d, ong, 'kit-alimentario').reserved, 0);
  approve(s, requestId, 80);
  approve(s, requestId, 40, 'ong-puente');
  assert.equal(balance(s.d, s.d.requests[0])[0].unassigned, 0);
});
test('formulario rechaza campos, cantidades, productos repetidos y unidades incompatibles sin guardar', () => {
  for (const lines of [
    [{ productId: 'kit-alimentario', quantity: -3 }],
    [
      { productId: 'kit-alimentario', quantity: 2 },
      { productId: 'kit-alimentario', quantity: 3 },
    ],
    [{ productId: 'inexistente', quantity: 1 }],
    [{ productId: 'kit-alimentario', quantity: 1, unit: 'litro' }],
  ]) {
    const s = session(),
      before = JSON.stringify(s.d);
    assert.throws(
      () =>
        s.run(com, 'CREATE_REQUEST', {
          population: 80,
          situation: 'Situación',
          justification: 'Urgencia',
          lines,
        }),
      /Revisa/,
    );
    assert.equal(JSON.stringify(s.d), before);
  }
});
test('aprobación parcial reserva exactamente el aporte y mantiene los saldos', () => {
  const s = session(),
    requestId = request(s);
  approve(s, requestId, 50);
  assert.deepEqual(stock(s.d, ong, 'kit-alimentario'), {
    physical: 100,
    reserved: 50,
    available: 50,
    cap: null,
  });
  const b = balance(s.d, s.d.requests[0])[0];
  assert.equal(b.unassigned, 50);
  assert.equal(b.unsatisfied, 100);
  assert.equal(b.approvedNotReceived, 50);
});
test('FEFO excluye lotes vencidos y respeta el tope acumulado por solicitud', () => {
  const d = fresh(),
    [early, late] = d.lots.filter(
      (l) => l.ngoId === ong && l.productId === 'kit-alimentario' && l.condition === 'APTO',
    );
  early.physical = 30;
  late.physical = 80;
  d.caps[`${ong}:kit-alimentario`] = 50;
  const expired = d.lots.find((l) => l.condition === 'VENCIDO');
  expired.physical = 1000;
  const s = session(d),
    requestId = request(s, 110);
  assert.throws(
    () => approve(s, requestId, 51),
    (e) => e.status === 409,
  );
  const assignmentId = approve(s, requestId, 50),
    allocations = s.d.assignments.find((a) => a.id === assignmentId).lines[0].allocations;
  assert.deepEqual(
    allocations.map((a) => a.quantity),
    [30, 20],
  );
  assert.equal(allocations[0].lotId, early.id);
  assert.equal(stock(s.d, ong, 'kit-alimentario').physical, 110);
});
test('ingreso rechaza una fecha imposible y no altera existencias', () => {
  const s = session(),
    before = JSON.stringify(s.d);
  assert.throws(
    () =>
      s.run(ong, 'ADD_STOCK', {
        productId: 'kit-alimentario',
        quantity: 10,
        warehouseId: 'acopio-amanecer',
        expiry: '2027-02-31',
        cap: null,
      }),
    /datos del ingreso/,
  );
  assert.equal(JSON.stringify(s.d), before);
});
test('una merma no puede consumir cantidades reservadas y el fallo no deja efectos parciales', () => {
  const s = session(),
    requestId = request(s);
  approve(s, requestId, 80);
  const before = JSON.stringify(s.d),
    lot = s.d.lots.find((l) => l.reserved === 80);
  assert.throws(
    () => s.run(ong, 'ADJUST_STOCK', { id: lot.id, delta: -21, reason: 'Daño' }),
    /debajo/,
  );
  assert.equal(JSON.stringify(s.d), before);
  s.run(ong, 'ADJUST_STOCK', { id: lot.id, delta: -5, reason: 'Conteo' });
  assert.equal(stock(s.d, ong, 'kit-alimentario').available, 15);
});
test('recorrido excluye vías bloqueadas; sin recorrido no hay retiro ni descuento', () => {
  const s = session(),
    req = request(s, 30, 'cura-mori'),
    assignment = approve(s, req, 30),
    dispatchId = prepareAndClaim(s.run.bind(s), ong, assignment, bri).id;
  const target = s.d.graph.edges.find(
    (edge) => edge.from === 'acopio-amanecer' && edge.to === 'cura-mori',
  );
  target.blocked = true;
  const x = s.d.dispatches.find((x) => x.id === dispatchId);
  assert.equal(suggestedRoute(s.d, x).available, false);
  const before = JSON.stringify(s.d);
  assert.throws(() => s.run(bri, 'WITHDRAW', { id: x.id, complete: true }), /recorrido/);
  assert.equal(JSON.stringify(s.d), before);
  const available = suggestedRoute(s.d, { warehouseId: 'acopio-amanecer', communeId: com });
  assert.ok(available.available);
  assert.ok(available.points.length >= 2);
  assert.ok(available.edgeIds.every((id) => !s.d.graph.edges.find((e) => e.id === id).blocked));
  assert.match(available.source, /sintéticos/);
});
test('flujo completo: autorización, retiro único, llegada, recepción parcial y documentos habilitados', () => {
  const s = session(),
    req = request(s),
    assignment = approve(s, req, 70),
    dispatch = prepareAndClaim(s.run.bind(s), ong, assignment, bri).id;
  assert.equal(stock(s.d, ong, 'kit-alimentario').physical, 100);
  assert.throws(() => s.run(bri, 'ARRIVE', { id: dispatch }), /después/);
  assert.throws(() => s.run(com, 'RECEIVE', { id: dispatch, lines: [] }), /aún no llegó/);
  s.run(bri, 'WITHDRAW', { id: dispatch, complete: true });
  assert.deepEqual(stock(s.d, ong, 'kit-alimentario'), {
    physical: 30,
    reserved: 0,
    available: 30,
    cap: null,
  });
  assert.throws(() => s.run(bri, 'WITHDRAW', { id: dispatch, complete: true }), /ya fue/);
  s.run(bri, 'ARRIVE', { id: dispatch });
  assert.equal(s.d.receipts.length, 0);
  s.run(com, 'RECEIVE', {
    id: dispatch,
    lines: [
      {
        productId: 'kit-alimentario',
        conforming: 65,
        damaged: 3,
        missing: 2,
        wrong: 0,
        reason: 'Diferencia ficticia',
      },
    ],
  });
  const b = balance(s.d, s.d.requests[0])[0];
  assert.equal(b.received, 65);
  assert.equal(b.unassigned, 30);
  assert.equal(b.unsatisfied, 35);
  assert.equal(b.approvedNotReceived, 5);
  assert.throws(() => s.run(com, 'RECEIVE', { id: dispatch, lines: [] }), /ya fue/);
});
test('recepción exige conciliar faltantes y justificar diferencias sin guardar cantidades inválidas', () => {
  const s = session(),
    req = request(s, 10),
    assignment = approve(s, req, 10),
    dispatch = prepareAndClaim(s.run.bind(s), ong, assignment, bri).id;
  s.run(bri, 'WITHDRAW', { id: dispatch, complete: true });
  s.run(bri, 'ARRIVE', { id: dispatch });
  const line = {
    productId: 'kit-alimentario',
    conforming: 7,
    damaged: 0,
    missing: 3,
    wrong: 0,
    reason: 'Tres kits no llegaron.',
  };
  for (const invalid of [
    { ...line, conforming: 10 },
    { ...line, missing: -1 },
    { ...line, missing: 2.5 },
    { ...line, reason: '   ' },
  ]) {
    const before = JSON.stringify(s.d);
    assert.throws(
      () => s.run(com, 'RECEIVE', { id: dispatch, lines: [invalid] }),
      (error) => error.status === 422,
    );
    assert.equal(JSON.stringify(s.d), before);
  }
  s.run(com, 'RECEIVE', { id: dispatch, lines: [line] });
  assert.equal(s.d.receipts[0].state, 'CON_OBSERVACIONES');
  assert.deepEqual(s.d.receipts[0].lines[0], line);
  assert.equal(balance(s.d, s.d.requests[0])[0].received, 7);
});
test('permisos y proyecciones protegen recursos de entidades y roles ajenos', () => {
  const s = session(),
    req = request(s),
    payload = supportPayload(s.d, req, 'acopio-amanecer'),
    before = JSON.stringify(s.d);
  assert.throws(() => s.run('ong-puente', 'COMMIT_SUPPORT', payload), /accesible/);
  assert.throws(() => s.run('la-arena', 'COMMIT_SUPPORT', payload), /rol/);
  assert.equal(JSON.stringify(s.d), before);
  const comView = view(
    s.d,
    s.d.users.find((u) => u.entityId === com),
  );
  assert.equal(comView.stock.length, 0);
  assert.equal(comView.lots.length, 0);
  assert.equal(comView.proposals.length, 0);
  const dcView = view(
    s.d,
    s.d.users.find((u) => u.role === 'DC'),
  );
  assert.equal(dcView.lots.length, 0);
  assert.equal(dcView.stock.length, 0);
  assert.equal(dcView.warehouses.length, 0);
  assert.equal(dcView.reports.length, 0);
});
test('relación 1:1 y referencias cruzadas se validan antes de persistir', () => {
  const d = fresh();
  d.users.push({ ...d.users[0], id: 'otro-jefe' });
  assert.throws(() => validateState(d), /uno a uno/);
  const s = session(),
    req = request(s),
    assignment = approve(s, req, 50);
  prepareAndClaim(s.run.bind(s), ong, assignment, bri);
  const crossed = structuredClone(s.d);
  crossed.dispatches[0].communeId = 'la-arena';
  assert.throws(() => validateState(crossed), /cruzadas/);
});
test('evento de cierre genera un informe único, congelado y sin inventario privado', () => {
  const s = session();
  request(s);
  s.d.requests[0].emergencyId = s.d.activeEmergencyId;
  const event = {
    id: 'fin-test',
    type: 'EMERGENCIA_FINALIZADA',
    emergencyId: s.d.activeEmergencyId,
  };
  assert.equal(finalizeEmergency(s.d, event), true);
  const snapshot = JSON.stringify(s.d.reports[0]);
  assert.equal(finalizeEmergency(s.d, event), false);
  assert.equal(s.d.reports.length, 1);
  s.d.requests[0].situation = 'Cambio posterior';
  assert.equal(JSON.stringify(s.d.reports[0]), snapshot);
  assert.ok(
    s.d.reports[0].audit.every(
      (a) =>
        !['INGRESO_INVENTARIO', 'AJUSTE_INVENTARIO', 'SALIDA_FISICA_INVENTARIO'].includes(a.type),
    ),
  );
});
