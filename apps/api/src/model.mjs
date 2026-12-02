import { actorChoiceCommands, executeActorChoice, availablePickup } from './actor-choice.mjs';
import { shortestRoadRoute } from './road-routing.mjs';
import { cachedRoadRoute } from './route-service.mjs';
import { communityScenarios, assessPriority, assessmentMethod } from './assessments.mjs';

import { assignmentReservesStock } from '@alivia/contracts/assignment-state.mjs';
import {
  audit,
  balance,
  stock,
  eligibleLot,
  now,
  id,
  code,
  sum,
  fail,
  integer,
  isoDate,
  validLines,
  requireRole,
  owned,
  withRequestAssessment,
  withCommunityAssessment,
  publicUser,
  custodyLines,
  effectiveCommitment,
} from './domain-core.mjs';
export { audit, balance, stock, eligibleLot, publicUser, DomainError } from './domain-core.mjs';
import { transportCommands, executeTransport } from './transport.mjs';
import { validateCommand } from './validation.mjs';
import { inventoryCommands, executeInventory, reservationIssues } from './inventory.mjs';
import { checkDuplicate, amendRequest, authorizeReplacement } from './requests.mjs';
import {
  communityCommands,
  executeCommunity,
  communityView,
  validateCommunities,
  requestDestination,
} from './communities.mjs';
import { communityActor, guardCommunityCommand, isOpenRequest } from './community-access.mjs';
import { ngoActor, guardNgoCommand } from './ngo-access.mjs';
import { ngoCommands, executeNgo, ngoView, validateNgoAccess } from './ngos.mjs';
import {
  identityActor,
  identityCommands,
  identityView,
  executeIdentity,
  validateIdentities,
} from './identity-access.mjs';
import { eligibleBrigade, guardResponderCommand, responderActor } from './responder-access.mjs';
import {
  executeResponder,
  responderCommands,
  responderView,
  validateResponderAccess,
} from './responders.mjs';
import { validateEmergencyAccess } from './emergency-access.mjs';
export function suggestedRoute(d, dispatch) {
  if (dispatch.withdrawnAt && dispatch.routeAtWithdrawal) return dispatch.routeAtWithdrawal;
  const destination =
    dispatch.destination ?? d.requests?.find((r) => r.id === dispatch.requestId)?.destination;
  const commune = d.communes?.find((c) => c.id === dispatch.communeId);
  const warehouse = d.warehouses?.find((w) => w.id === dispatch.warehouseId);
  const calculated = cachedRoadRoute(
    warehouse?.geography?.position ?? warehouse?.position,
    destination?.position ?? commune?.position,
  );
  if (calculated) return calculated;
  if (destination && (!commune || destination.position.some((v, i) => v !== commune.position?.[i])))
    return {
      available: false,
      nodeIds: [],
      points: [],
      edgeIds: [],
      distance: 0,
      source: 'No hay una ruta verificada hasta el destino confirmado de esta solicitud.',
    };
  if (d.simulatedOperations === false) {
    return {
      available: false,
      nodeIds: [],
      points: [],
      edgeIds: [],
      distance: 0,
      source: 'Sin recorrido calculado para el destino confirmado.',
    };
  }
  const start = dispatch.warehouseId,
    goal = dispatch.communeId;
  const starts = d.graph.endpoints?.[start] ?? [start],
    goals = new Set(d.graph.endpoints?.[goal] ?? [goal]);
  const route = shortestRoadRoute(d.graph, starts, goals);
  if (route)
    return {
      ...route,
      nodeIds: [start, goal],
      source: d.graph.source ?? 'Red vial precargada',
      capturedAt: d.graph.capturedAt ?? null,
    };
  return {
    available: false,
    nodeIds: [],
    points: [],
    edgeIds: [],
    distance: 0,
    source: d.graph.source ?? 'Red vial precargada',
    capturedAt: d.graph.capturedAt ?? null,
  };
}
export function execute(d, user, type, body) {
  if (!user?.active) fail('Inicia sesión con una cuenta activa.', 401);
  if (user.role === 'DC') fail('Este perfil ya no tiene acceso operativo.', 403);
  if (identityCommands.has(type)) return executeIdentity(d, user, type, body);
  user = responderActor(d, ngoActor(d, communityActor(d, user)));
  if (responderCommands.has(type)) return executeResponder(d, user, type, body);
  if (ngoCommands.has(type)) return executeNgo(d, user, type, body);
  if (communityCommands.has(type)) return executeCommunity(d, user, type, body);
  validateCommand(type, body);
  guardCommunityCommand(d, user, type);
  guardNgoCommand(d, user, type);
  guardResponderCommand(d, user, type);
  if (['AUTHORIZE', 'REASSIGN_DISPATCH'].includes(type))
    fail('La ONG no asigna brigadas. Prepara la ayuda; una brigada debe asumirla.', 403);
  if (actorChoiceCommands.has(type)) return executeActorChoice(d, user, type, body);
  if (transportCommands.has(type)) return executeTransport(d, user, type, body, suggestedRoute);
  if (inventoryCommands.has(type)) return executeInventory(d, user, type, body);
  if (type === 'AMEND_REQUEST') return amendRequest(d, user, body);
  if (type === 'AUTHORIZE_REPLACEMENT') return authorizeReplacement(d, user, body);
  if (type === 'CREATE_REQUEST') {
    requireRole(user, 'COM');
    const fields = {};
    if (body.population !== null && !integer(body.population, 1))
      fields.population = 'Indica el número de personas afectadas o déjalo por confirmar.';
    if (!body.situation?.trim()) fields.situation = 'Describe la situación de la comunidad.';
    if (Object.keys(fields).length) fail('Completa los campos obligatorios.', 422, fields);
    validLines(d, body.lines);
    const possibleDuplicates = checkDuplicate(d, user, { ...body, emergencyId: null });
    const commune = d.communes.find((c) => c.id === user.entityId);
    const initialPriority = assessPriority(
      d.simulatedOperations === false
        ? d.communityAssessments?.[commune.id]
        : communityScenarios[commune.id],
      [body],
    ).level;
    const request = {
      id: id(),
      code: code('SOL', d.requests),
      communeId: user.entityId,
      emergencyId: null,
      submittedBy: { id: user.id, name: user.name, membershipId: user.membershipId ?? null },
      destination: requestDestination(d, user, body),
      population: body.population,
      situation: body.situation.trim(),
      justification: body.justification?.trim() ?? '',
      priority: initialPriority,
      prioritySimulated: d.simulatedOperations !== false,
      createdAt: now(),
      version: 1,
      lines: body.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
    };
    request.possibleDuplicates = possibleDuplicates;
    request.duplicateReason = body.duplicateReason ?? null;
    d.requests.push(request);
    audit(d, user, 'SOLICITUD_PRESENTADA', request.id, {
      lines: request.lines,
      population: request.population,
    });
    return { id: request.id, message: 'Solicitud registrada.' };
  }
  if (type === 'ADD_STOCK') {
    requireRole(user, 'ONG');
    validLines(d, [body]);
    const product = d.products.find((p) => p.id === body.productId);
    const warehouse = owned(d.warehouses, body.warehouseId, user, 'ngoId');
    if (warehouse.active === false)
      fail('Selecciona un almacén habilitado para registrar ingresos.', 422, {
        warehouseId: 'Almacén desactivado.',
      });
    const fields = {};
    if (
      product.expires &&
      (!isoDate(body.expiry) || body.expiry <= new Date().toISOString().slice(0, 10))
    )
      fields.expiry = 'Indica un vencimiento futuro válido.';
    if (body.cap !== null && body.cap !== undefined && !integer(body.cap, 1))
      fields.cap = 'Usa un entero positivo o deja el tope vacío.';
    if (Object.keys(fields).length) fail('Revisa los datos del ingreso.', 422, fields);
    const lot = {
      id: id(),
      ngoId: user.entityId,
      productId: body.productId,
      warehouseId: body.warehouseId,
      batch: body.batch?.trim() || 'Sin lote',
      expiry: product.expires ? body.expiry : null,
      condition: 'APTO',
      physical: body.quantity,
      reserved: 0,
      createdAt: now(),
    };
    d.lots.push(lot);
    d.inventoryRevision++;
    audit(d, user, 'INGRESO_INVENTARIO', lot.id, {
      productId: lot.productId,
      before: 0,
      after: lot.physical,
      quantity: body.quantity,
      warehouseId: lot.warehouseId,
    });
    return { id: lot.id, message: 'Ingreso registrado. Inventario actualizado.' };
  }
  if (type === 'ADJUST_STOCK') {
    requireRole(user, 'ONG');
    const lot = owned(d.lots, body.id, user, 'ngoId');
    if (!integer(Math.abs(body.delta), 1) || !body.reason?.trim())
      fail('Indica una variación entera distinta de cero y su motivo.', 422, {
        delta: 'El ajuste debe ser un entero distinto de cero.',
        reason: 'El motivo es obligatorio.',
      });
    if (lot.physical + body.delta < lot.reserved || lot.physical + body.delta < 0)
      fail(
        'El ajuste dejaría el stock físico por debajo de la reserva. No se guardó ningún cambio.',
        409,
        { delta: `Puedes reducir como máximo ${lot.physical - lot.reserved}.` },
      );
    const before = lot.physical;
    lot.physical += body.delta;
    d.inventoryRevision++;
    audit(d, user, 'AJUSTE_INVENTARIO', lot.id, {
      productId: lot.productId,
      before,
      after: lot.physical,
      delta: body.delta,
      reason: body.reason.trim(),
    });
    return { message: 'Cantidad del lote actualizada.' };
  }
  fail('Operación desconocida.', 404);
}

export function finalizeEmergency(d, event) {
  if (event.type !== 'EMERGENCIA_FINALIZADA' || d.processedEvents.includes(event.id)) return false;
  const emergency = d.emergencies.find((e) => e.id === event.emergencyId);
  if (!emergency || emergency.state === 'FINALIZADA') return false;
  emergency.state = 'FINALIZADA';
  emergency.closedAt = now();
  for (const p of d.proposals.filter(
    (p) =>
      p.state === 'PENDIENTE' &&
      d.requests.find((r) => r.id === p.requestId)?.emergencyId === emergency.id,
  )) {
    p.state = 'INVALIDADA';
    p.reason = 'La emergencia finalizó.';
  }
  const requests = d.requests.filter((r) => r.emergencyId === emergency.id),
    requestIds = new Set(requests.map((r) => r.id));
  const dispatches = d.dispatches.filter((x) => requestIds.has(x.requestId));
  audit(d, event.actor ?? null, 'EMERGENCIA_FINALIZADA', emergency.id, {
    eventId: event.id,
    source: event.operator ? 'Administración explícita' : 'Evento de escenario',
    operator: event.operator ?? 'sistema',
  });
  const proposalIds = new Set(
    d.proposals.filter((p) => requestIds.has(p.requestId)).map((p) => p.id),
  );
  const assignmentIds = new Set(
    d.assignments.filter((a) => requestIds.has(a.requestId)).map((a) => a.id),
  );
  const dispatchIds = new Set(dispatches.map((x) => x.id));
  const receipts = d.receipts.filter((r) => requestIds.has(r.requestId));
  const receiptIds = new Set(receipts.map((r) => r.id));
  const reportEvents = d.audit.filter(
    (a) =>
      a.type !== 'SALIDA_FISICA_INVENTARIO' &&
      (requestIds.has(a.objectId) ||
        a.objectId === emergency.id ||
        proposalIds.has(a.objectId) ||
        assignmentIds.has(a.objectId) ||
        dispatchIds.has(a.objectId) ||
        receiptIds.has(a.objectId)),
  );
  const report = {
    id: id(),
    code: code('INF', d.reports),
    emergency: structuredClone(emergency),
    publishedAt: now(),
    requests: requests.map((r) => structuredClone(withRequestAssessment(d, r))),
    dispatches: dispatches.map((x) => ({
      ...structuredClone(x),
      route: structuredClone(x.routeAtWithdrawal ?? suggestedRoute(d, x)),
    })),
    catalogs: structuredClone({
      products: d.products,
      communes: d.communes,
      ngos: d.ngos.map(({ warehouseId, ...n }) => n),
      brigades: d.brigades,
    }),
    receipts: structuredClone(receipts).map(({ evidence, ...r }) => ({
      ...r,
      evidenceName: evidence?.name ?? null,
    })),
    proposals: structuredClone(d.proposals.filter((p) => proposalIds.has(p.id))),
    assignments: structuredClone(d.assignments.filter((a) => assignmentIds.has(a.id))).map((a) => ({
      ...a,
      resolutions: (a.resolutions ?? []).map(({ previous, ...r }) => r),
      lines: a.lines.map(({ allocations, ...l }) => l),
    })),
    audit: structuredClone(reportEvents),
  };
  d.reports.push(report);
  d.processedEvents.push(event.id);
  return true;
}

export function validateState(d) {
  const unique = (rows, label) => {
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      fail(`Identificador duplicado: ${label}.`, 500);
  };
  for (const name of [
    'products',
    'communes',
    'ngos',
    'warehouses',
    'brigades',
    'emergencies',
    'users',
    'lots',
    'requests',
    'proposals',
    'assignments',
    'dispatches',
    'receipts',
  ])
    unique(d[name], name);
  const validQuantityLines = (lines, allowEmpty = false) => {
    if (
      !Array.isArray(lines) ||
      (!allowEmpty && !lines.length) ||
      new Set(lines.map((l) => l.productId)).size !== lines.length ||
      lines.some((l) => !integer(l.quantity, 1) || !d.products.some((p) => p.id === l.productId))
    )
      fail('Renglones cuantitativos inválidos.', 500);
  };
  for (const lot of d.lots)
    if (
      !d.products.some((p) => p.id === lot.productId) ||
      !d.warehouses.some((w) => w.id === lot.warehouseId && w.ngoId === lot.ngoId)
    )
      fail('Lote con producto, organización u origen inválido.', 500);
  for (const r of d.requests) validQuantityLines(r.lines);
  for (const p of d.proposals) validQuantityLines(p.lines);
  for (const a of d.assignments) validQuantityLines(a.lines);
  for (const x of d.dispatches) validQuantityLines(x.lines, x.state === 'RETIRO_IMPOSIBLE');
  if (
    new Set(d.dispatches.map((x) => x.assignmentId)).size !== d.dispatches.length ||
    new Set(d.receipts.map((r) => r.dispatchId)).size !== d.receipts.length
  )
    fail('Asignación o recepción duplicada.', 500);

  for (const lot of d.lots)
    if (!integer(lot.physical) || !integer(lot.reserved) || lot.reserved > lot.physical)
      fail('Invariante de inventario incumplida.', 500);
  for (const role of ['COM', 'ONG', 'BRI']) {
    if (
      (role === 'COM' && d.communityAccessVersion) ||
      (role === 'ONG' && d.ngoAccessVersion) ||
      (role === 'BRI' && d.responderAccessVersion)
    )
      continue;
    const entities = role === 'COM' ? d.communes : role === 'ONG' ? d.ngos : d.brigades;
    for (const entity of entities)
      if (
        !d.users.some((u) => u.role === role && u.entityId === entity.id) ||
        d.users.filter((u) => u.role === role && u.entityId === entity.id && u.active).length > 1
      )
        fail('La relación jefe–entidad debe ser uno a uno.', 500);
    for (const user of d.users.filter((u) => u.role === role))
      if (!entities.some((e) => e.id === user.entityId))
        fail('El jefe debe pertenecer a una entidad existente.', 500);
  }
  if (d.users.some((u) => u.role === 'DC' && u.entityId !== null))
    fail('Defensa Civil no tiene entidad operativa asignada.', 500);
  if (
    d.users.some(
      (u) =>
        !['COM', 'ONG', 'BRI', 'DC', 'ADMIN', 'PENDING'].includes(u.role) ||
        (['ADMIN', 'PENDING'].includes(u.role) && u.entityId !== null),
    )
  )
    fail('Rol o contexto de cuenta inválido.', 500);
  validateCommunities(d);
  validateNgoAccess(d);
  validateResponderAccess(d);
  validateIdentities(d);
  validateEmergencyAccess(d);
  const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
  const requests = byId(d.requests),
    proposals = byId(d.proposals),
    lots = byId(d.lots);
  const assignments = byId(d.assignments),
    dispatches = byId(d.dispatches),
    receipts = byId(d.receipts);
  const receiptsByDispatch = new Map(d.receipts.map((receipt) => [receipt.dispatchId, receipt]));
  for (const r of d.requests)
    if (
      !d.communes.some((c) => c.id === r.communeId) ||
      (r.emergencyId != null && !d.emergencies.some((e) => e.id === r.emergencyId))
    )
      fail('Solicitud con referencias inválidas.', 500);
  for (const p of d.proposals)
    if (!requests.has(p.requestId) || !d.ngos.some((n) => n.id === p.ngoId))
      fail('Propuesta con referencias inválidas.', 500);
  for (const a of d.assignments) {
    const p = proposals.get(a.proposalId);
    if (!p || p.ngoId !== a.ngoId || p.requestId !== a.requestId)
      fail('Asignación con referencias cruzadas.', 500);
    for (const l of a.lines)
      for (const allocation of l.allocations) {
        const lot = lots.get(allocation.lotId);
        if (
          !lot ||
          lot.ngoId !== a.ngoId ||
          lot.productId !== l.productId ||
          lot.warehouseId !== a.warehouseId
        )
          fail('Reserva con lote ajeno o incompatible.', 500);
      }
  }
  for (const x of d.dispatches) {
    const receipt = receiptsByDispatch.get(x.id);
    if (custodyLines({ receipts: receipt ? [receipt] : [] }, x).some((l) => !integer(l.quantity)))
      fail('Custodia negativa o inválida.', 500);
    const a = assignments.get(x.assignmentId),
      r = requests.get(x.requestId);
    if (
      !a ||
      !r ||
      a.ngoId !== x.ngoId ||
      a.requestId !== x.requestId ||
      a.warehouseId !== x.warehouseId ||
      r.communeId !== x.communeId ||
      !d.brigades.some((b) => b.id === x.brigadeId)
    )
      fail('Despacho con referencias cruzadas.', 500);
  }
  for (const r of d.receipts) {
    const dispatch = dispatches.get(r.dispatchId);
    if (!dispatch || dispatch.communeId !== r.communeId || dispatch.requestId !== r.requestId)
      fail('Recepción con destino o despacho inválido.', 500);
  }
  const expectedReservations = new Map(d.lots.map((l) => [l.id, 0]));
  for (const a of d.assignments) {
    for (const line of a.lines) {
      if (
        !integer(line.quantity, 1) ||
        !integer(line.released ?? 0) ||
        (line.released ?? 0) > line.quantity
      )
        fail('Compromiso cuantitativo inválido.', 500);
      if (
        sum(line.allocations, (a) => a.quantity) !== line.quantity ||
        sum(line.allocations, (a) => a.released ?? 0) !== (line.released ?? 0)
      )
        fail('Los lotes no concilian con el compromiso.', 500);
      const links = line.replacementLinks ?? [];
      if (
        sum(links, (l) => l.quantity) > line.quantity ||
        new Set(links.map((l) => l.receiptId)).size !== links.length ||
        links.some((l) => {
          const receipt = receipts.get(l.receiptId);
          return (
            !integer(l.quantity, 1) ||
            !receipt ||
            receipt.requestId !== a.requestId ||
            !receipt.lines.some((rl) => rl.productId === line.productId && rl.replacement)
          );
        })
      )
        fail('Vínculo de reposición inválido.', 500);
      for (const allocation of line.allocations) {
        if (
          !integer(allocation.quantity, 1) ||
          !integer(allocation.released ?? 0) ||
          (allocation.released ?? 0) > allocation.quantity
        )
          fail('Cantidad de reserva inválida.', 500);
        if (assignmentReservesStock(a))
          expectedReservations.set(
            allocation.lotId,
            expectedReservations.get(allocation.lotId) +
              allocation.quantity -
              (allocation.released ?? 0),
          );
      }
    }
  }
  for (const lot of d.lots)
    if (lot.reserved !== expectedReservations.get(lot.id))
      fail('La reserva física no coincide con sus compromisos.', 500);
  for (const r of d.receipts)
    for (const line of r.lines) {
      const sent = dispatches
        .get(r.dispatchId)
        ?.lines.find((l) => l.productId === line.productId)?.quantity;
      const total = line.conforming + line.missing + line.damaged + line.wrong;
      if (
        sent === undefined ||
        total > sent ||
        (r.final !== false && total + (line.excludedBeforeReceipt ?? 0) !== sent)
      )
        fail('Recepción no conciliada con el retiro.', 500);
      if (![line.conforming, line.missing, line.damaged, line.wrong].every((n) => integer(n)))
        fail('Recepción con cantidades inválidas.', 500);
      if (
        line.replacement &&
        ['damaged', 'wrong', 'missing'].some(
          (k) => !integer(line.replacement[k]) || line.replacement[k] > line[k],
        )
      )
        fail('Reposición superior a la discrepancia.', 500);
    }
  const groupByRequest = (rows) => Map.groupBy(rows, (row) => row.requestId);
  const assignmentsByRequest = groupByRequest(d.assignments);
  const dispatchesByRequest = groupByRequest(d.dispatches);
  const receiptsByRequest = groupByRequest(d.receipts);
  for (const request of d.requests) {
    // References above guarantee that all records used by balance belong to this request.
    const scope = {
      assignments: assignmentsByRequest.get(request.id) ?? [],
      dispatches: dispatchesByRequest.get(request.id) ?? [],
      receipts: receiptsByRequest.get(request.id) ?? [],
    };
    for (const line of balance(scope, request))
      if (line.approved > line.requested || line.received > line.withdrawn)
        fail('La cobertura excede la solicitud o el retiro.', 500);
  }
}

export function view(d, user) {
  user = identityActor(d, responderActor(d, ngoActor(d, communityActor(d, user))));
  const base = {
    user: publicUser(user),
    communityAccessVersion: d.communityAccessVersion ?? null,
    ...(d.communityAccessVersion ? communityView(d, user) : {}),
    products: d.products,
    emergencies: d.emergencies.map(({ id, name, state }) => ({ id, name, state })),
    activeEmergencyId: null,
    assessmentMethod,
    geographicScenarios: [],
    communes: [],
    ngos: [],
    brigades: [],
    warehouses: [],
    requests: [],
    proposals: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    lots: [],
    stock: [],
    warehouseStock: [],
    movements: [],
    reports: [],
    graph: null,
  };
  if (d.ngoAccessVersion) Object.assign(base, ngoView(d, user));
  if (d.responderAccessVersion) Object.assign(base, responderView(d, user));
  Object.assign(base, identityView(d, user));
  if (d.operationId) base.operationId = d.operationId;
  if (d.administrativeAccessVersion)
    base.administrativeAccessVersion = d.administrativeAccessVersion;
  if (user.role === 'ADMIN') {
    base.communes = d.communes;
    base.ngos = d.ngos;
    base.brigades = d.brigades;
    return base;
  }
  if (user.role === 'PENDING') return base;
  if (user.role === 'COM') {
    base.requests = d.requests.filter((r) => r.communeId === user.entityId);
    base.dispatches = d.dispatches.filter((x) => x.communeId === user.entityId);
    base.receipts = d.receipts.filter((r) => r.communeId === user.entityId);
    base.communes = d.communes.filter((c) => c.id === user.entityId);
  } else if (user.role === 'ONG') {
    base.assignments = d.assignments
      .filter((a) => a.ngoId === user.entityId)
      .map((a) => ({
        ...a,
        issues: reservationIssues(d, a),
        lines: a.lines.map(({ allocations, ...line }) => ({
          ...line,
          effectiveQuantity: effectiveCommitment(d, a, line.productId),
        })),
      }));
    base.dispatches = d.dispatches.filter((x) => x.ngoId === user.entityId);
    base.receipts = d.receipts
      .filter((r) => base.dispatches.some((x) => x.id === r.dispatchId))
      .map(({ evidence, ...r }) => ({ ...r, evidenceName: evidence?.name ?? null }));
    const requestIds = new Set(base.assignments.map((x) => x.requestId));
    base.requests = d.requests.filter(
      (r) =>
        requestIds.has(r.id) ||
        (isOpenRequest(d, r) && balance(d, r).some((l) => l.unassigned > 0)),
    );
    base.communes = d.communes.filter((c) => base.requests.some((r) => r.communeId === c.id));
    base.lots = d.lots.filter((l) => l.ngoId === user.entityId);
    base.stock = d.products.map((p) => ({
      productId: p.id,
      ...stock(d, user.entityId, p.id),
      unusableReserved: sum(
        base.lots.filter((l) => l.productId === p.id && !eligibleLot(l)),
        (l) => l.reserved,
      ),
      unusablePhysical: sum(
        base.lots.filter((l) => l.productId === p.id && !eligibleLot(l)),
        (l) => l.physical,
      ),
    }));
    base.movements = d.audit.filter((a) => base.lots.some((l) => l.id === a.objectId));
    base.warehouses = d.warehouses.filter((w) => w.ngoId === user.entityId);
    base.warehouseStock = base.warehouses.flatMap((w) =>
      d.products.map((p) => ({
        warehouseId: w.id,
        productId: p.id,
        ...stock(d, user.entityId, p.id, w.id),
      })),
    );
  } else if (user.role === 'BRI') {
    base.availablePickups = d.assignments
      .filter((a) => availablePickup(d, a))
      .map((a) => {
        const request = d.requests.find((r) => r.id === a.requestId);
        return {
          id: a.id,
          requestId: a.requestId,
          communeId: request.communeId,
          destination: structuredClone(
            d.dispatches.find((x) => x.assignmentId === a.id)?.destination ?? request.destination,
          ),
          ngoId: a.ngoId,
          warehouseId: a.warehouseId,
          version: a.preparationVersion ?? 0,
          preparedAt: a.preparedAt ?? null,
          interrupted: d.dispatches.some(
            (x) => x.assignmentId === a.id && x.state === 'INTERRUMPIDO',
          ),
          usable: !reservationIssues(d, a).length,
          lines: a.lines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity - (l.released ?? 0),
          })),
        };
      });
    base.dispatches = d.dispatches
      .filter(
        (x) =>
          ((x.acceptedAt || x.withdrawnAt || !['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state)) &&
            x.brigadeId === user.entityId) ||
          x.pendingHandoff?.brigadeId === user.entityId,
      )
      .map((x) => ({ ...x, route: suggestedRoute(d, x) }));
    base.receipts = d.receipts
      .filter((r) => base.dispatches.some((x) => x.id === r.dispatchId))
      .map(({ evidence, ...r }) => ({ ...r, evidenceName: evidence?.name ?? null }));
    base.requests = d.requests
      .filter(
        (r) =>
          base.dispatches.some((x) => x.requestId === r.id) ||
          base.availablePickups.some((x) => x.requestId === r.id),
      )
      .map((r) => ({
        id: r.id,
        code: r.code,
        communeId: r.communeId,
        emergencyId: r.emergencyId,
        destination: r.destination,
        submittedBy: r.submittedBy,
        createdAt: r.createdAt,
      }));
    base.communes = d.communes.filter(
      (c) =>
        base.dispatches.some((x) => x.communeId === c.id) ||
        base.availablePickups.some((x) => x.communeId === c.id),
    );
    base.graph = blockedRoads(d);
    base.warehouses = d.warehouses.filter(
      (w) =>
        base.dispatches.some((x) => x.warehouseId === w.id) ||
        base.availablePickups.some((x) => x.warehouseId === w.id),
    );
  }
  base.dispatches = base.dispatches.map((x) => {
    const lines = custodyLines(d, x);
    return {
      ...x,
      preparationPending:
        ['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state) &&
        !x.withdrawnAt &&
        !d.assignments.find((a) => a.id === x.assignmentId)?.preparedAt,
      custody: {
        holder: lines.some((line) => line.quantity > 0) ? x.brigadeId : null,
        location: x.lastLocation ?? null,
        lines,
      },
    };
  });
  base.communes = base.communes.map((c) => withCommunityAssessment(d, c));
  if (user.role !== 'BRI') base.requests = base.requests.map((r) => withRequestAssessment(d, r));
  base.ngos = d.ngos
    .filter(
      (n) =>
        n.id === user.entityId ||
        base.dispatches.some((x) => x.ngoId === n.id) ||
        base.availablePickups?.some((x) => x.ngoId === n.id),
    )
    .map(({ warehouseId, ...n }) => n);
  base.brigades =
    user.role === 'ONG'
      ? d.brigades.filter(
          (b) => eligibleBrigade(d, b.id) || base.dispatches.some((x) => x.brigadeId === b.id),
        )
      : user.role === 'BRI'
        ? d.brigades.filter(
            (b) =>
              b.id === user.entityId ||
              b.active !== false ||
              base.dispatches.some((x) => x.brigadeId === b.id),
          )
        : d.brigades.filter(
            (b) => b.id === user.entityId || base.dispatches.some((x) => x.brigadeId === b.id),
          );
  const redactUnlinked = (entry, linked) => (linked ? entry : { ...entry, contact: undefined });
  if (user.role === 'ONG') {
    const linkedCommunes = new Set(
      [
        ...base.assignments.map((a) => d.requests.find((r) => r.id === a.requestId)?.communeId),
        ...base.dispatches.map((x) => x.communeId),
      ].filter(Boolean),
    );
    const linkedBrigades = new Set(base.dispatches.map((x) => x.brigadeId));
    base.communes = base.communes.map((c) => redactUnlinked(c, linkedCommunes.has(c.id)));
    base.brigades = base.brigades.map((b) => redactUnlinked(b, linkedBrigades.has(b.id)));
  } else if (user.role === 'BRI') {
    const linkedCommunes = new Set(base.dispatches.map((x) => x.communeId));
    const linkedNgos = new Set(base.dispatches.map((x) => x.ngoId));
    const linkedBrigades = new Set(
      [
        user.entityId,
        ...base.dispatches.map((x) => x.brigadeId),
        ...base.dispatches.map((x) => x.pendingHandoff?.brigadeId),
      ].filter(Boolean),
    );
    base.communes = base.communes.map((c) => redactUnlinked(c, linkedCommunes.has(c.id)));
    base.ngos = base.ngos.map((n) => redactUnlinked(n, linkedNgos.has(n.id)));
    base.brigades = base.brigades.map((b) => redactUnlinked(b, linkedBrigades.has(b.id)));
  }
  return base;
}
function blockedRoads(d) {
  const blocked = d.graph.edges.filter((e) => e.blocked),
    nodes = new Set(blocked.flatMap((e) => [e.from, e.to]));
  return {
    nodes: d.graph.nodes.filter((n) => nodes.has(n.id)),
    edges: blocked,
    source: d.graph.source,
    capturedAt: d.graph.capturedAt ?? null,
  };
}
