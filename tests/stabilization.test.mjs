import { supportPayload } from './helpers/operation-inputs.mjs';
import { prepareAndClaim } from './helpers/prepare-and-claim.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed } from '../apps/api/src/seed.mjs';
import { execute, validateState, stock, balance, view } from '../apps/api/src/model.mjs';
import { custodyLines } from '../apps/api/src/domain-core.mjs';

function session() {
  let d = createSeed();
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
  d.caps = {};
  d.inventoryRevision = 0;
  d.lots.forEach((l) => {
    l.physical = 0;
    l.reserved = 0;
  });
  d.lots.find((l) => l.ngoId === 'ong-amanecer' && l.productId === 'kit-alimentario').physical =
    100;
  return {
    get d() {
      return d;
    },
    run(entity, type, body) {
      const next = structuredClone(d),
        result = execute(
          next,
          next.users.find((u) => u.entityId === entity && u.active),
          type,
          body,
        );
      validateState(next);
      d = next;
      return result;
    },
  };
}
const com = 'catacaos',
  ngo = 'ong-amanecer',
  bri = 'brigada-norte';
const requestBody = (quantity = 100) => ({
  population: 100,
  situation: 'Caso sintético de estabilización',
  justification: 'Prueba aislada',
  lines: [{ productId: 'kit-alimentario', quantity }],
});
const request = (s, quantity = 100) => s.run(com, 'CREATE_REQUEST', requestBody(quantity)).id;
const approve = (s, req, quantity = 70, warehouseId = 'acopio-amanecer') =>
  s.run(
    ngo,
    'COMMIT_SUPPORT',
    supportPayload(s.d, req, warehouseId, [{ productId: 'kit-alimentario', quantity }]),
  ).id;
const dispatch = (s, quantity = 70) => {
  const req = request(s);
  const a = approve(s, req, quantity);
  return prepareAndClaim(s.run.bind(s), ngo, a, bri).id;
};
const received = (conforming, damaged = 0, missing = 0) => [
  {
    productId: 'kit-alimentario',
    conforming,
    damaged,
    wrong: 0,
    missing,
    reason: damaged || missing ? 'Diferencia verificada' : '',
  },
];

test('reserva vencida puede sustituirse o liberarse; se conserva historia y almacén', () => {
  const s = session(),
    req = request(s),
    a = approve(s, req);
  const lot = s.d.lots.find((l) => l.reserved > 0);
  lot.expiry = '2000-01-01';
  assert.equal(
    view(
      s.d,
      s.d.users.find((u) => u.entityId === ngo),
    ).assignments[0].issues.length,
    1,
  );
  assert.throws(
    () => s.run(ngo, 'PREPARE_DELIVERY', { id: a, confirmed: true, version: 0 }),
    /no es utilizable/,
  );
  const before = structuredClone(s.d);
  assert.throws(
    () =>
      s.run(ngo, 'RESOLVE_RESERVATION', {
        id: a,
        mode: 'SUBSTITUTE',
        reason: 'Buscar lote utilizable',
      }),
    /suficientes/,
  );
  assert.deepEqual(s.d, before);
  s.run(ngo, 'ADD_STOCK', {
    productId: 'kit-alimentario',
    quantity: 80,
    warehouseId: 'acopio-amanecer',
    expiry: '2030-12-01',
  });
  s.run(ngo, 'RESOLVE_RESERVATION', {
    id: a,
    mode: 'SUBSTITUTE',
    reason: 'Sustituir lote vencido',
  });
  assert.equal(s.d.lots.find((l) => l.id === lot.id).reserved, 0);
  assert.equal(s.d.assignments[0].resolutions.length, 1);
  assert.equal(stock(s.d, ngo, 'kit-alimentario').reserved, 70);
  s.run(ngo, 'RESOLVE_RESERVATION', {
    id: a,
    mode: 'RELEASE',
    reason: 'Cancelar compromiso no ejecutable',
  });
  assert.equal(stock(s.d, ngo, 'kit-alimentario').reserved, 0);
  assert.equal(balance(s.d, s.d.requests[0])[0].unassigned, 100);
});

test('recuento con merma real libera reservas afectadas sin cantidades negativas', () => {
  const s = session(),
    req = request(s);
  approve(s, req);
  const lot = s.d.lots.find((l) => l.reserved > 0);
  s.run(ngo, 'MARK_LOT', {
    id: lot.id,
    condition: 'DANADO',
    physical: 20,
    reason: 'Recuento físico tras daño',
  });
  assert.equal(s.d.lots.find((l) => l.id === lot.id).reserved, 0);
  assert.equal(s.d.lots.find((l) => l.id === lot.id).physical, 20);
  assert.equal(s.d.assignments[0].state, 'LIBERADA');
});

test('el compromiso reserva en el almacén elegido', () => {
  const s = session();
  s.d.lots.forEach((l) => {
    l.physical = 0;
  });
  s.d.warehouses.push({ ...s.d.warehouses[0], id: 'segundo-almacen', name: 'Almacén de prueba' });
  s.run(ngo, 'ADD_STOCK', {
    productId: 'kit-alimentario',
    quantity: 50,
    warehouseId: 'segundo-almacen',
    expiry: '2030-01-01',
  });
  const req = request(s, 50);
  assert.throws(
    () => approve(s, req, 50),
    (e) => e.status === 409,
  );
  const visible = view(
    s.d,
    s.d.users.find((u) => u.entityId === ngo),
  );
  assert.equal(
    visible.warehouseStock.find(
      (s) => s.warehouseId === 'segundo-almacen' && s.productId === 'kit-alimentario',
    ).available,
    50,
  );
  assert.equal(
    visible.warehouseStock.find(
      (s) => s.warehouseId === 'acopio-amanecer' && s.productId === 'kit-alimentario',
    ).available,
    0,
  );
  assert.deepEqual(
    view(
      s.d,
      s.d.users.find((u) => u.role === 'DC'),
    ).warehouseStock,
    [],
  );
  const a = approve(s, req, 50, 'segundo-almacen'),
    assignment = s.d.assignments.find((a1) => a1.id === a);
  assert.equal(assignment.warehouseId, 'segundo-almacen');
  assert.ok(
    assignment.lines[0].allocations.every(
      (a1) => s.d.lots.find((l) => l.id === a1.lotId).warehouseId === 'segundo-almacen',
    ),
  );
});

test('los ingresos de stock conservan los topes y no generan propuestas', () => {
  const s = session();
  s.run(ngo, 'SET_CAP', { productId: 'kit-alimentario', cap: 20, reason: 'Distribución inicial' });
  request(s);
  s.run(ngo, 'ADD_STOCK', {
    productId: 'frazada',
    quantity: 1,
    warehouseId: 'acopio-amanecer',
    cap: null,
  });
  assert.deepEqual(s.d.proposals, []);
  s.run(ngo, 'ADD_STOCK', {
    productId: 'kit-alimentario',
    quantity: 1,
    warehouseId: 'acopio-amanecer',
    expiry: '2030-01-01',
    cap: null,
  });
  assert.equal(s.d.caps[`${ngo}:kit-alimentario`], 20);
  assert.deepEqual(s.d.proposals, []);
});

test('posible duplicado requiere motivo y enmienda conserva versión anterior', () => {
  const s = session(),
    req = request(s);
  assert.throws(
    () => request(s),
    (e) => e.status === 409 && Boolean(e.fields.duplicateReason),
  );
  s.run(com, 'AMEND_REQUEST', {
    ...requestBody(80),
    id: req,
    version: 1,
    reason: 'Corrección del conteo inicial',
  });
  assert.equal(s.d.requests[0].revisions[0].lines[0].quantity, 100);
  assert.equal(s.d.requests[0].version, 2);
  assert.throws(
    () =>
      s.run(com, 'AMEND_REQUEST', {
        ...requestBody(60),
        id: req,
        version: 1,
        reason: 'Versión atrasada',
      }),
    /versión vigente/,
  );
  approve(s, req, 70);
  assert.throws(
    () =>
      s.run(com, 'AMEND_REQUEST', {
        ...requestBody(60),
        id: req,
        version: 2,
        reason: 'Reducir compromiso',
      }),
    /comprometido/,
  );
  s.run(com, 'CREATE_REQUEST', {
    ...requestBody(10),
    duplicateReason: 'Necesidad adicional de familias recién llegadas',
  });
  assert.equal(s.d.requests.length, 2);
});

test('100 solicitados, 70 retirados, 65 conformes y 5 dañados: reposición no crea demanda', () => {
  const s = session(),
    x = dispatch(s);
  s.run(bri, 'WITHDRAW', { id: x, complete: true });
  s.run(bri, 'ARRIVE', { id: x });
  s.run(com, 'RECEIVE', { id: x, lines: received(65, 5) });
  const r = s.d.receipts[0];
  s.run(com, 'AUTHORIZE_REPLACEMENT', {
    id: r.id,
    version: r.version,
    reason: 'Reposición de daño conciliado',
  });
  const b = balance(s.d, s.d.requests[0])[0];
  assert.equal(b.requested, 100);
  assert.equal(b.received, 65);
  assert.equal(b.unsatisfied, 35);
  assert.equal(b.unassigned, 35);
  assert.equal(s.d.requests.length, 1);
  assert.equal(b.grossApproved, 70);
  const replacement = approve(s, s.d.requests[0].id, 5);
  assert.deepEqual(s.d.assignments.find((a) => a.id === replacement).lines[0].replacementLinks, [
    { receiptId: r.id, quantity: 5 },
  ]);
  assert.equal(balance(s.d, s.d.requests[0])[0].unsatisfied, 35);
  assert.throws(
    () =>
      s.run(com, 'AUTHORIZE_REPLACEMENT', {
        id: r.id,
        version: r.version + 1,
        reason: 'Intentar duplicación',
      }),
    /ya tiene/,
  );
});

test('varias brigadas, parcial, interrupción y devolución conservan custodia y stock', () => {
  const s = session();
  s.d.brigades.push({ id: 'brigada-sur', name: 'Brigada de prueba' });
  s.d.users.push({
    ...s.d.users.find((u) => u.role === 'BRI'),
    id: 'responsable-sur',
    entityId: 'brigada-sur',
    email: 'sur@demo.local',
  });
  const req = request(s),
    a = approve(s, req, 80);
  assert.throws(
    () => s.run(ngo, 'AUTHORIZE', { id: a, brigadeId: 'brigada-sur' }),
    (e) => e.status === 403,
  );
  const x = prepareAndClaim(s.run.bind(s), ngo, a, 'brigada-sur').id;
  assert.throws(
    () => s.run(bri, 'WITHDRAW', { id: x, complete: true }),
    (e) => e.status === 404,
  );
  s.run('brigada-sur', 'WITHDRAW', {
    id: x,
    lines: [{ productId: 'kit-alimentario', quantity: 50 }],
    reason: 'Capacidad física de retiro reducida',
  });
  assert.equal(stock(s.d, ngo, 'kit-alimentario').physical, 50);
  assert.equal(stock(s.d, ngo, 'kit-alimentario').reserved, 0);
  s.run('brigada-sur', 'DISPATCH_INCIDENT', {
    id: x,
    kind: 'RUTA_BLOQUEADA',
    reason: 'Vía obstruida en campo',
    location: 'Punto de retorno de prueba',
  });
  assert.throws(
    () =>
      s.run('brigada-sur', 'RESUME_DISPATCH', {
        id: x,
        reason: 'Intento sin comprobación',
        location: 'Mismo lugar',
      }),
    /bloqueado/,
  );
  s.run('brigada-sur', 'REQUEST_RETURN', {
    id: x,
    lines: [{ productId: 'kit-alimentario', quantity: 50 }],
    reason: 'Regreso al almacén',
    location: 'Acopio de origen',
  });
  assert.equal(
    stock(s.d, ngo, 'kit-alimentario').physical,
    50,
    'declarar devolución no acredita entrada física',
  );
  s.run(ngo, 'ACCEPT_RETURN', { id: x, reason: 'Conteo físico recibido' });
  assert.equal(s.d.lots.at(-1).condition, 'CUARENTENA');
  assert.equal(s.d.lots.at(-1).physical, 50);
  assert.equal(custodyLines(s.d, s.d.dispatches[0])[0].quantity, 0);
  assert.equal(balance(s.d, s.d.requests[0])[0].unassigned, 100);
});

test('transferencia requiere aceptación y recepción parcial se acumula sin duplicar', () => {
  const s = session(),
    x = dispatch(s);
  s.run(bri, 'WITHDRAW', { id: x, complete: true });
  s.d.brigades.push({ id: 'sur', name: 'Equipo Sur de prueba' });
  s.d.users.push({
    ...s.d.users.find((u) => u.role === 'BRI'),
    id: 'jefe-sur',
    entityId: 'sur',
    email: 'sur@demo.local',
  });
  s.run(bri, 'OFFER_HANDOFF', {
    id: x,
    brigadeId: 'sur',
    reason: 'Relevo de turno',
    location: 'Punto de relevo',
  });
  assert.equal(s.d.dispatches[0].brigadeId, bri);
  s.run('sur', 'ACCEPT_HANDOFF', {
    id: x,
    reason: 'Carga contada y recibida',
    location: 'Punto de relevo',
  });
  assert.equal(s.d.dispatches[0].brigadeId, 'sur');
  s.run('sur', 'ARRIVE', { id: x });
  s.run(com, 'RECEIVE', { id: x, final: false, lines: received(30) });
  assert.equal(s.d.receipts[0].state, 'PARCIAL');
  assert.equal(custodyLines(s.d, s.d.dispatches[0])[0].quantity, 40);
  s.run(com, 'RECEIVE', { id: x, version: 1, final: true, lines: received(40) });
  assert.equal(s.d.receipts.length, 1);
  assert.equal(s.d.receipts[0].lines[0].conforming, 70);
  assert.equal(s.d.receipts[0].events.length, 2);
  const s2 = session(),
    x2 = dispatch(s2);
  s2.run(bri, 'WITHDRAW', { id: x2, complete: true });
  s2.run(bri, 'ARRIVE', { id: x2 });
  s2.run(com, 'RECEIVE', { id: x2, final: false, lines: received(30) });
  s2.run(bri, 'REQUEST_RETURN', {
    id: x2,
    lines: [{ productId: 'kit-alimentario', quantity: 40 }],
    reason: 'Retorno de carga no entregada',
    location: 'Acopio original',
  });
  s2.run(ngo, 'ACCEPT_RETURN', { id: x2, reason: 'Cuarenta unidades contadas' });
  s2.run(com, 'RECEIVE', { id: x2, version: 1, final: true, lines: received(0) });
  assert.equal(s2.d.receipts[0].lines[0].excludedBeforeReceipt, 40);
  assert.equal(s2.d.receipts[0].lines[0].conforming, 30);
  assert.equal(s2.d.audit.find((a) => a.type === 'ACCEPT_RETURN').detail.lines[0].quantity, 40);
  assert.equal(custodyLines(s2.d, s2.d.dispatches[0])[0].quantity, 0);
});

test('entradas malformadas se rechazan de forma controlada antes de cambiar datos', () => {
  const s = session(),
    before = structuredClone(s.d);
  for (const situation of [1, [], {}, null])
    assert.throws(
      () => s.run(com, 'CREATE_REQUEST', { ...requestBody(), situation }),
      (e) => e.status === 422,
    );
  assert.throws(
    () =>
      s.run(ngo, 'ADD_STOCK', {
        warehouseId: 'acopio-amanecer',
        productId: 'frazada',
        quantity: 1e30,
      }),
    (e) => e.status === 422,
  );
  assert.deepEqual(s.d, before);
});

test('retirar desde un segundo almacén requiere recorrido humano verificado y conserva origen', () => {
  const s = session();
  s.d.lots.forEach((l) => {
    l.physical = 0;
  });
  s.d.warehouses.push({ ...s.d.warehouses[0], id: 'otro-origen', name: 'Origen de prueba' });
  s.run(ngo, 'ADD_STOCK', {
    productId: 'kit-alimentario',
    warehouseId: 'otro-origen',
    quantity: 10,
    expiry: '2030-01-01',
  });
  const req = request(s, 10),
    a = approve(s, req, 10, 'otro-origen'),
    x = prepareAndClaim(s.run.bind(s), ngo, a, bri).id;
  assert.throws(() => s.run(bri, 'WITHDRAW', { id: x, complete: true }), /recorrido/);
  s.d.simulatedOperations = false;
  s.run(bri, 'VERIFY_ROUTE', {
    id: x,
    available: true,
    source: 'Verificación sintética de campo',
    location: 'Origen de prueba',
  });
  s.run(bri, 'WITHDRAW', { id: x, complete: true });
  assert.equal(
    s.d.dispatches[0].routeVerificationAtWithdrawal.source,
    'Verificación sintética de campo',
  );
  assert.ok(
    s.d.audit.some((a) => a.type === 'VERIFY_ROUTE' && a.detail.verification.available === true),
  );
  assert.equal(s.d.dispatches[0].warehouseId, 'otro-origen');
  assert.equal(s.d.dispatches[0].lines[0].quantity, 10);
  assert.equal(s.d.lots.find((l) => l.warehouseId === 'otro-origen').physical, 0);
});

test('retiro imposible libera reserva y pérdida tras recepción no duplica reposición', () => {
  const s = session(),
    x = dispatch(s);
  const before = structuredClone(s.d);
  assert.throws(
    () =>
      s.run(bri, 'DISPATCH_INCIDENT', {
        id: x,
        kind: 'RETIRO_IMPOSIBLE',
        reason: 'No se pudo cargar ayuda',
        location: 'Acopio de prueba',
      }),
    (e) => e.status === 422,
  );
  assert.deepEqual(s.d, before);
  s.run(bri, 'DISPATCH_INCIDENT', {
    id: x,
    kind: 'INTERRUPCION',
    reason: 'Carga temporalmente detenida',
    location: 'Acopio de prueba',
  });
  assert.equal(s.d.dispatches[0].state, 'INTERRUMPIDO');
  assert.equal(stock(s.d, ngo, 'kit-alimentario').reserved, 70);
  s.run(bri, 'WITHDRAW', {
    id: x,
    lines: [{ productId: 'kit-alimentario', quantity: 0 }],
    reason: 'Cancelación del retiro físico',
  });
  assert.equal(s.d.dispatches[0].state, 'RETIRO_IMPOSIBLE');
  assert.equal(stock(s.d, ngo, 'kit-alimentario').physical, 100);
  assert.equal(stock(s.d, ngo, 'kit-alimentario').reserved, 0);
  const s2 = session(),
    x2 = dispatch(s2);
  s2.run(bri, 'WITHDRAW', { id: x2, complete: true });
  s2.run(bri, 'ARRIVE', { id: x2 });
  s2.run(com, 'RECEIVE', { id: x2, lines: received(65, 0, 5) });
  const r = s2.d.receipts[0];
  s2.run(com, 'AUTHORIZE_REPLACEMENT', {
    id: r.id,
    version: r.version,
    reason: 'Reponer cinco faltantes',
  });
  s2.run(ngo, 'RESOLVE_LOSS', {
    id: x2,
    lines: [{ productId: 'kit-alimentario', quantity: 5 }],
    reason: 'Faltantes conciliados y pérdida comprobada',
    location: 'Destino de prueba',
  });
  assert.equal(balance(s2.d, s2.d.requests[0])[0].unassigned, 35);
  assert.equal(custodyLines(s2.d, s2.d.dispatches[0])[0].quantity, 0);
});

test('una reserva con lotes incompletos nunca permite un retiro fantasma', () => {
  const s = session(),
    req = request(s);
  approve(s, req, 70);
  const line = s.d.assignments[0].lines[0];
  line.allocations[0].quantity -= 1;
  s.d.lots.find((l) => l.id === line.allocations[0].lotId).reserved -= 1;
  assert.throws(() => validateState(s.d), /no concilian/);
});
