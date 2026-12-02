import { randomBytes, scryptSync } from 'node:crypto';
import {
  accountDefinitions,
  demoPassword,
  products,
  communes,
  ngos,
  warehouses,
  brigade,
  roadGraph,
} from './config.mjs';
import { audit, execute, finalizeEmergency, stock, validateState } from './model.mjs';

export function createSeed() {
  const d = {
    schema: 2,
    geographyVersion: 'fixture-local-1',
    simulatedOperations: true,
    products: structuredClone(products),
    communes: structuredClone(communes),
    ngos: structuredClone(ngos),
    warehouses: structuredClone(warehouses),
    brigades: [structuredClone(brigade)],
    graph: structuredClone(roadGraph),
    users: accountDefinitions.map((u) => {
      const salt = randomBytes(16).toString('hex');
      return { ...u, salt, passwordHash: scryptSync(demoPassword, salt, 64).toString('hex') };
    }),
    emergencies: [
      {
        id: 'lluvias-2026',
        name: 'Lluvias intensas · Bajo Piura',
        state: 'ACTIVA',
        startAt: '2026-10-10T08:00:00-05:00',
        description: 'Escenario ficticio de distribución humanitaria.',
      },
      {
        id: 'simulacro-previo',
        name: 'Simulacro de atención · septiembre',
        state: 'ACTIVA',
        startAt: '2026-09-20T08:00:00-05:00',
        description: 'Escenario histórico ficticio para revisar el informe final.',
      },
    ],
    memberships: [],
    admissions: [],
    invitations: [],
    centers: [],
    ngoMemberships: [],
    ngoAdmissions: [],
    ngoInvitations: [],
    loginAliases: [],
    brigadeMemberships: [],
    brigadeAdmissions: [],
    responderInvitations: [],
    supervisionAccesses: [],
    coordinationAccesses: [],
    activeEmergencyId: 'lluvias-2026',
    lots: [],
    caps: {},
    inventoryRevision: 0,
    requests: [],
    proposals: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    audit: [],
    reports: [],
    responses: {},
    processedEvents: [],
    commands: {},
  };
  const quantities = [
    [200, 120, 40, 70, 80],
    [120, 90, 15, 45, 60],
    [80, 60, 20, 35, 40],
  ];
  for (const [i, ngo] of d.ngos.entries())
    for (const [j, product] of d.products.slice(0, quantities[i].length).entries()) {
      const user = d.users.find((u) => u.entityId === ngo.id);
      for (const [k, quantity] of [
        Math.ceil(quantities[i][j] / 2),
        Math.floor(quantities[i][j] / 2),
      ].entries()) {
        execute(d, user, 'ADD_STOCK', {
          productId: product.id,
          quantity,
          unit: product.unit,
          warehouseId: ngo.warehouseId,
          batch: `DEMO-${i + 1}${j + 1}-${k + 1}`,
          expiry: product.expires ? `2027-${k ? '08' : '02'}-28` : null,
          cap: null,
        });
      }
    }
  // Un lote no utilizable hace visible la exclusión por condición/vencimiento.
  d.lots.push({
    id: 'lote-vencido-demo',
    ngoId: d.ngos[0].id,
    productId: 'kit-alimentario',
    warehouseId: d.ngos[0].warehouseId,
    batch: 'DEMO-VENCIDO',
    expiry: '2026-01-01',
    condition: 'VENCIDO',
    physical: 12,
    reserved: 0,
    createdAt: '2026-01-01T08:00:00-05:00',
  });
  const userFor = (entityId) => d.users.find((u) => u.entityId === entityId);
  function request(communeId, lines, situation) {
    const id = execute(d, userFor(communeId), 'CREATE_REQUEST', {
      population: d.communes.find((c) => c.id === communeId).population,
      situation:
        situation ??
        'Familias afectadas por lluvias intensas. Acceso limitado a suministros básicos.',
      justification: 'Se necesita asistencia para los próximos días.',
      lines,
    }).id;
    d.requests.find((row) => row.id === id).emergencyId = d.activeEmergencyId;
    return id;
  }
  function advance(requestId, stage, discrepancy = false) {
    const request = d.requests.find((row) => row.id === requestId);
    const ngo = d.ngos.find((row) =>
      request.lines.every(
        (line) => stock(d, row.id, line.productId, row.warehouseId).available >= line.quantity,
      ),
    );
    const assignmentId = execute(d, userFor(ngo.id), 'COMMIT_SUPPORT', {
      id: request.id,
      version: request.version,
      warehouseId: ngo.warehouseId,
      lines: request.lines,
    }).id;
    if (stage === 'RESERVADA') return;
    execute(d, userFor(ngo.id), 'PREPARE_DELIVERY', {
      id: assignmentId,
      confirmed: true,
      version: 0,
    });
    const dispatchId = execute(d, userFor(brigade.id), 'CLAIM_DELIVERY', {
      id: assignmentId,
      version: 1,
      capacityConfirmed: true,
    }).id;
    if (stage === 'AUTORIZADO') return;
    execute(d, userFor(brigade.id), 'WITHDRAW', { id: dispatchId, complete: true });
    if (stage === 'EN_TRANSITO') return;
    execute(d, userFor(brigade.id), 'ARRIVE', { id: dispatchId });
    if (stage === 'LLEGADA_REGISTRADA') return;
    const dispatch = d.dispatches.find((x) => x.id === dispatchId);
    execute(d, userFor(dispatch.communeId), 'RECEIVE', {
      id: dispatchId,
      lines: dispatch.lines.map((l, i) => ({
        productId: l.productId,
        conforming: l.quantity - (discrepancy && !i ? 3 : 0),
        damaged: discrepancy && !i ? 3 : 0,
        missing: 0,
        wrong: 0,
        reason: discrepancy && !i ? 'Tres unidades dañadas por humedad durante el traslado.' : '',
      })),
      observation: discrepancy ? 'Recepción con diferencia registrada en el escenario.' : '',
    });
  }
  d.activeEmergencyId = 'simulacro-previo';
  advance(
    request(
      'piura',
      [{ productId: 'kit-alimentario', quantity: 40 }],
      'Escenario histórico: asistencia a familias tras el simulacro.',
    ),
    'RECIBIDA',
    true,
  );
  finalizeEmergency(d, {
    id: 'evento-fin-simulacro',
    type: 'EMERGENCIA_FINALIZADA',
    emergencyId: 'simulacro-previo',
  });
  d.activeEmergencyId = 'lluvias-2026';
  advance(request('la-arena', [{ productId: 'kit-alimentario', quantity: 20 }]), 'RESERVADA');
  advance(request('cura-mori', [{ productId: 'frazada', quantity: 15 }]), 'AUTORIZADO');
  advance(request('la-union', [{ productId: 'agua', quantity: 15 }]), 'AUTORIZADO');
  advance(request('catacaos', [{ productId: 'higiene', quantity: 15 }]), 'LLEGADA_REGISTRADA');
  advance(request('bernal', [{ productId: 'carpa', quantity: 8 }]), 'RECIBIDA', true);
  advance(request('monte-castillo', [{ productId: 'frazada', quantity: 10 }]), 'RECIBIDA');
  request(
    'catacaos',
    [
      { productId: 'kit-alimentario', quantity: 100 },
      { productId: 'carpa', quantity: 20 },
    ],
    '80 familias requieren alimentos y refugio temporal. Solicitud de demostración para recorrer el flujo completo.',
  );
  request(
    'piura',
    [{ productId: 'carpa', quantity: 120 }],
    'Escenario de inventario insuficiente: se solicitan más carpas que las disponibles.',
  );
  audit(
    d,
    null,
    'ESCENARIO_INICIAL_CARGADO',
    'demo',
    'Sedes y vías geográficas verificadas. Actores, asociaciones con sedes, riesgos, bloqueos, existencias y cantidades operativas simulados.',
  );
  validateState(d);
  return d;
}
