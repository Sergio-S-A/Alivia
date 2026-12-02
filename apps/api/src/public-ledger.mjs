import { balance, sum } from './domain-core.mjs';
import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';

export { publicTrackingCode };
const indexedCache = new WeakMap();

export const ALLOWED_CATEGORIES = new Set([
  'all',
  'ingresos',
  'solicitudes',
  'aportes',
  'traslados',
  'entregas',
  'incidencias',
]);
export const ALLOWED_CASE_STAGES = new Set(['all', 'open', 'transit', 'delivered']);

const CATEGORY_LABELS = {
  ingresos: 'Ingreso de stock',
  solicitudes: 'Solicitud',
  aportes: 'Aporte ONG',
  traslados: 'Traslado',
  entregas: 'Entrega confirmada',
  incidencias: 'Incidencia / conciliación',
};

export const AUDIT_PUBLIC_MAP = {
  INGRESO_INVENTARIO: { category: 'ingresos', label: 'Ingreso de stock verificado' },
  AJUSTE_INVENTARIO: { category: 'ingresos', label: 'Ajuste verificado de inventario' },
  DEVOLUCION_FISICA_INVENTARIO: {
    category: 'incidencias',
    label: 'Devolución reingresada a cuarentena',
  },
  SOLICITUD_PRESENTADA: { category: 'solicitudes', label: 'Solicitud comunitaria registrada' },
  SOLICITUD_CORREGIDA: { category: 'solicitudes', label: 'Solicitud actualizada por comunidad' },
  PROPUESTA_APROBADA_Y_RESERVADA: { category: 'aportes', label: 'Aporte aprobado y reservado' },
  APORTE_ELEGIDO_Y_RESERVADO: { category: 'aportes', label: 'Aporte comprometido y reservado' },
  APORTE_PREPARADO: { category: 'aportes', label: 'Carga preparada para recojo' },
  RESERVA_LIBERADA: { category: 'incidencias', label: 'Reserva liberada' },
  ENTREGA_ASUMIDA: { category: 'traslados', label: 'Brigada asumió el traslado' },
  ASIGNACION_ANTERIOR_ACEPTADA: { category: 'traslados', label: 'Brigada aceptó el traslado' },
  RETIRO_COMPLETO_CONFIRMADO: { category: 'traslados', label: 'Carga retirada para traslado' },
  RETIRO_PARCIAL_CONFIRMADO: { category: 'traslados', label: 'Retiro parcial confirmado' },
  LLEGADA_REGISTRADA: { category: 'traslados', label: 'Llegada registrada en destino' },
  ACCEPT_HANDOFF: { category: 'traslados', label: 'Custodia transferida entre brigadas' },
  RESUME_DISPATCH: { category: 'traslados', label: 'Traslado reanudado' },
  RECEPCION_CONFORME: { category: 'entregas', label: 'Entrega confirmada conforme' },
  RECEPCION_CON_OBSERVACIONES: {
    category: 'entregas',
    label: 'Entrega confirmada con observaciones',
  },
  RECEPCION_PARCIAL: { category: 'entregas', label: 'Conteo parcial de entrega registrado' },
  DISPATCH_INCIDENT: { category: 'incidencias', label: 'Incidencia reportada en ruta' },
  REQUEST_RETURN: { category: 'incidencias', label: 'Devolución solicitada por brigada' },
  ACCEPT_RETURN: { category: 'incidencias', label: 'Devolución verificada por ONG' },
  RESOLVE_LOSS: { category: 'incidencias', label: 'Diferencia o pérdida conciliada' },
};

const DISPATCH_STATE_LABELS = {
  AUTORIZADO: 'Listo para recojo',
  EN_TRANSITO: 'En camino con brigada',
  LLEGADA_REGISTRADA: 'Llegó · esperando confirmación',
  INTERRUMPIDO: 'Traslado interrumpido',
  RETIRO_IMPOSIBLE: 'Retiro no realizado',
  DEVUELTO: 'Carga devuelta a acopio',
  CONCILIADO: 'Cerrado y conciliado',
  CANCELADO: 'Traslado cancelado',
};

function indexBy(rows) {
  return new Map((rows ?? []).map((row) => [row.id, row]));
}

function formatLineSummary(productsById, lines) {
  if (!Array.isArray(lines) || !lines.length) return '';
  return lines
    .filter((line) => (line.quantity ?? line.conforming ?? 0) > 0)
    .map((line) => {
      const product = productsById.get(line.productId);
      const qty = line.quantity ?? line.conforming ?? 0;
      return `${qty} ${product?.name ?? line.productId}`;
    })
    .join(', ');
}

function buildMaps(snapshot) {
  const requestCodes = new Map();
  const requestByPublicCode = new Map();
  for (const r of snapshot.requests ?? []) {
    const pub = r.publicCode ?? publicTrackingCode('request', r.id);
    requestCodes.set(r.id, pub);
    requestByPublicCode.set(pub, r);
  }
  for (const r of snapshot.requests ?? []) {
    const alias = publicTrackingCode('request', r.id);
    if (!requestByPublicCode.has(alias)) requestByPublicCode.set(alias, r);
  }
  const dispatchCodes = new Map();
  const dispatchByPublicCode = new Map();
  for (const x of snapshot.dispatches ?? []) {
    const pub = x.publicCode ?? publicTrackingCode('dispatch', x.id);
    dispatchCodes.set(x.id, pub);
    dispatchByPublicCode.set(pub, x);
  }
  for (const x of snapshot.dispatches ?? []) {
    const alias = publicTrackingCode('dispatch', x.id);
    if (!dispatchByPublicCode.has(alias)) dispatchByPublicCode.set(alias, x);
  }
  return {
    products: indexBy(snapshot.products),
    communes: indexBy(snapshot.communes),
    ngos: indexBy(snapshot.ngos),
    warehouses: indexBy(snapshot.warehouses),
    brigades: indexBy(snapshot.brigades),
    emergencies: indexBy(snapshot.emergencies),
    requests: indexBy(snapshot.requests),
    assignments: indexBy(snapshot.assignments),
    dispatches: indexBy(snapshot.dispatches),
    receipts: indexBy(snapshot.receipts),
    lots: indexBy(snapshot.lots),
    requestCodes,
    requestByPublicCode,
    dispatchCodes,
    dispatchByPublicCode,
  };
}

function caseProgress(snapshot, request, maps) {
  const rows = balance(snapshot, request);
  const assignments = snapshot.assignments.filter(
    (a) => a.requestId === request.id && a.state !== 'LIBERADA' && a.state !== 'CANCELADA',
  );
  const dispatches = snapshot.dispatches.filter(
    (x) => x.requestId === request.id && !['CANCELADO', 'RETIRO_IMPOSIBLE'].includes(x.state),
  );
  const receipts = snapshot.receipts.filter((r) => r.requestId === request.id);
  const finalReceipts = receipts.filter((r) => r.final !== false);
  const hasPartialReceipt = receipts.length > finalReceipts.length;

  const unitsRequested = sum(rows, (l) => l.requested);
  const unitsCommitted = sum(rows, (l) => l.approved);
  const unitsWithdrawn = sum(rows, (l) => l.withdrawn);
  const unitsDelivered = sum(rows, (l) => l.received);

  const hasCommitment = unitsCommitted > 0 || assignments.length > 0;
  const hasPrepared = assignments.some((a) => Boolean(a.preparedAt)) || dispatches.length > 0;
  const hasInTransit = dispatches.some(
    (x) =>
      Boolean(x.withdrawnAt) ||
      ['EN_TRANSITO', 'LLEGADA_REGISTRADA', 'CONCILIADO'].includes(x.state),
  );
  const hasArrival =
    dispatches.some((x) => Boolean(x.arrivedAt) || x.state === 'LLEGADA_REGISTRADA') ||
    receipts.length > 0;
  const hasConfirmed = finalReceipts.length > 0 && !hasPartialReceipt;
  const hasInterrupted = dispatches.some((x) => x.state === 'INTERRUMPIDO');
  const hasObservations = finalReceipts.some((r) => r.state === 'CON_OBSERVACIONES');

  let stage = 1;
  let stageLabel = 'Solicitud registrada';
  let state = 'PRESENTADA';
  let stageBucket = 'open';
  if (hasConfirmed && unitsDelivered >= unitsRequested) {
    stage = 5;
    stageLabel = hasObservations ? 'Entregada con observaciones' : 'Entregada y confirmada';
    state = hasObservations ? 'CON_OBSERVACIONES' : 'ENTREGADA';
    stageBucket = 'delivered';
  } else if (hasConfirmed) {
    stage = 5;
    stageLabel = hasObservations
      ? 'Recepción final con observaciones'
      : 'Recepción final de parte de la ayuda';
    state = hasObservations ? 'CON_OBSERVACIONES' : 'PARCIAL';
    stageBucket = 'delivered';
  } else if (hasPartialReceipt) {
    stage = 5;
    stageLabel = 'Recepción parcial · falta confirmación final';
    state = 'PARCIAL';
    stageBucket = 'transit';
  } else if (hasInterrupted) {
    stage = 4;
    stageLabel = 'Traslado con incidencia en ruta';
    state = 'INTERRUMPIDO';
    stageBucket = 'transit';
  } else if (hasArrival) {
    stage = 4;
    stageLabel = 'Llegó · falta confirmar la recepción';
    state = 'LLEGADA_REGISTRADA';
    stageBucket = 'transit';
  } else if (hasInTransit) {
    stage = 4;
    stageLabel = 'En camino con brigada';
    state = 'EN_TRANSITO';
    stageBucket = 'transit';
  } else if (hasPrepared) {
    stage = 3;
    stageLabel = dispatches.length ? 'Lista para recoger · brigada asignada' : 'Lista para recoger';
    state = 'PREPARADA';
    stageBucket = 'transit';
  } else if (hasCommitment) {
    stage = 2;
    stageLabel = 'Ayuda comprometida por ONG';
    state = 'EN_ATENCION';
    stageBucket = 'open';
  }

  const timestamps = [
    request.createdAt,
    ...assignments.map((a) => a.preparedAt || a.createdAt),
    ...dispatches.flatMap((x) => [x.acceptedAt, x.withdrawnAt, x.arrivedAt, x.createdAt]),
    ...receipts.map((r) => r.confirmedAt),
  ]
    .filter(Boolean)
    .sort();

  const commune = maps.communes.get(request.communeId);
  const emergency = request.emergencyId ? maps.emergencies.get(request.emergencyId) : null;

  return {
    rows,
    assignments,
    dispatches,
    receipts,
    finalReceipts,
    commune,
    emergency,
    unitsRequested,
    unitsCommitted,
    unitsWithdrawn,
    unitsDelivered,
    hasCommitment,
    hasPrepared,
    hasInTransit,
    hasArrival,
    hasConfirmed,
    hasInterrupted,
    hasObservations,
    stage,
    stageLabel,
    stageBucket,
    state,
    progressPercent: hasPartialReceipt ? 80 : Math.round((stage / 5) * 100),
    updatedAt: timestamps.at(-1) ?? request.createdAt ?? null,
  };
}

function buildTransactionsList(snapshot, maps) {
  const items = [];

  for (const entry of snapshot.audit ?? []) {
    const meta = AUDIT_PUBLIC_MAP[entry.type];
    if (!meta) continue;
    const detail = entry.detail ?? {};

    let code = null;
    let trackCode = null;
    let emergencyId = null;
    let origin;
    let destination;
    let units;
    let summary;
    let status = meta.label;
    let hasDifference = false;

    if (meta.category === 'ingresos' || entry.type === 'DEVOLUCION_FISICA_INVENTARIO') {
      const lot = maps.lots.get(entry.objectId);
      const product = maps.products.get(detail.productId ?? lot?.productId);
      const warehouse = maps.warehouses.get(detail.warehouseId ?? lot?.warehouseId);
      const ngo = maps.ngos.get(lot?.ngoId ?? warehouse?.ngoId ?? entry.entityId);
      const qty = Math.abs(Number(detail.quantity ?? detail.delta ?? 0));
      units = qty;
      origin = ngo?.name ?? 'Organización aliada';
      destination = 'Centro de acopio verificado';
      if (detail.dispatchId) {
        const dispatch = maps.dispatches.get(detail.dispatchId);
        code = dispatch ? maps.dispatchCodes.get(dispatch.id) : null;
        const req = dispatch ? maps.requests.get(dispatch.requestId) : null;
        trackCode = req ? maps.requestCodes.get(req.id) : null;
        emergencyId = req?.emergencyId ?? null;
      }
      const actionWord =
        entry.type === 'AJUSTE_INVENTARIO'
          ? Number(detail.delta) < 0
            ? 'Reducción de'
            : 'Ajuste de'
          : entry.type === 'DEVOLUCION_FISICA_INVENTARIO'
            ? 'Reingreso de'
            : 'Ingreso de';
      summary = product
        ? `${actionWord} ${qty} ${product.name} (${product.unit})`
        : `${actionWord} ${qty} unidades`;
      if (entry.type === 'DEVOLUCION_FISICA_INVENTARIO') hasDifference = true;
    } else if (entry.type === 'SOLICITUD_PRESENTADA' || entry.type === 'SOLICITUD_CORREGIDA') {
      const req = maps.requests.get(entry.objectId);
      if (!req) continue;
      const commune = maps.communes.get(req.communeId);
      const pubCode = maps.requestCodes.get(req.id);
      code = pubCode;
      trackCode = pubCode;
      emergencyId = req.emergencyId ?? null;
      origin = commune?.zone ? `${commune.name} · ${commune.zone}` : (commune?.name ?? 'Comunidad');
      destination = null;
      const lines = detail.lines ?? req.lines ?? [];
      units = sum(lines, (l) => Number(l.quantity ?? 0));
      summary = formatLineSummary(maps.products, lines);
    } else if (
      [
        'PROPUESTA_APROBADA_Y_RESERVADA',
        'APORTE_ELEGIDO_Y_RESERVADO',
        'APORTE_PREPARADO',
        'RESERVA_LIBERADA',
      ].includes(entry.type)
    ) {
      const assignment = maps.assignments.get(entry.objectId);
      const req = assignment
        ? maps.requests.get(assignment.requestId)
        : maps.requests.get(detail.requestId);
      if (!req) continue;
      const ngo = maps.ngos.get(assignment?.ngoId ?? entry.entityId);
      const commune = maps.communes.get(req.communeId);
      const pubCode = maps.requestCodes.get(req.id);
      code = pubCode;
      trackCode = pubCode;
      emergencyId = req.emergencyId ?? null;
      origin = ngo?.name ?? 'Organización';
      destination = commune?.name ?? 'Comunidad';
      const lines = detail.lines ?? assignment?.lines ?? [];
      units = sum(lines, (l) => Number(l.quantity ?? 0));
      summary = formatLineSummary(maps.products, lines);
      if (entry.type === 'RESERVA_LIBERADA') hasDifference = true;
    } else if (
      ['RECEPCION_CONFORME', 'RECEPCION_CON_OBSERVACIONES', 'RECEPCION_PARCIAL'].includes(
        entry.type,
      )
    ) {
      const receipt = maps.receipts.get(entry.objectId);
      const dispatch = maps.dispatches.get(detail.dispatchId ?? receipt?.dispatchId);
      const req = dispatch
        ? maps.requests.get(dispatch.requestId)
        : receipt
          ? maps.requests.get(receipt.requestId)
          : null;
      if (!dispatch || !req) continue;
      const brigade = maps.brigades.get(dispatch.brigadeId);
      const commune = maps.communes.get(req.communeId);
      code = maps.dispatchCodes.get(dispatch.id);
      trackCode = maps.requestCodes.get(req.id);
      emergencyId = req.emergencyId ?? null;
      origin = brigade?.name ?? 'Brigada';
      destination = commune?.name ?? 'Comunidad';
      const lines = detail.lines ?? receipt?.lines ?? [];
      const conforming = sum(lines, (l) => Number(l.conforming ?? 0));
      const diff = sum(
        lines,
        (l) => Number(l.damaged ?? 0) + Number(l.wrong ?? 0) + Number(l.missing ?? 0),
      );
      units = conforming;
      hasDifference = diff > 0 || entry.type === 'RECEPCION_CON_OBSERVACIONES';
      summary = lines
        .map((l) => {
          const name = maps.products.get(l.productId)?.name ?? l.productId;
          const issues = Number(l.damaged ?? 0) + Number(l.wrong ?? 0) + Number(l.missing ?? 0);
          return issues > 0
            ? `${l.conforming} ${name} conformes (${issues} con diferencia)`
            : `${l.conforming} ${name} conformes`;
        })
        .join(', ');
    } else {
      const dispatch = maps.dispatches.get(entry.objectId);
      const req = dispatch ? maps.requests.get(dispatch.requestId) : null;
      if (!dispatch || !req) continue;
      const ngo = maps.ngos.get(dispatch.ngoId);
      const brigade = maps.brigades.get(dispatch.brigadeId);
      const commune = maps.communes.get(req.communeId);
      code = maps.dispatchCodes.get(dispatch.id);
      trackCode = maps.requestCodes.get(req.id);
      emergencyId = req.emergencyId ?? null;
      origin = ['ACCEPT_RETURN', 'RESOLVE_LOSS'].includes(entry.type)
        ? (ngo?.name ?? 'Organización')
        : (brigade?.name ?? 'Brigada');
      destination = ['REQUEST_RETURN', 'ACCEPT_RETURN'].includes(entry.type)
        ? (ngo?.name ?? 'Organización aliada')
        : (commune?.name ?? 'Comunidad');
      const lines = detail.lines ?? dispatch.lines ?? [];
      units = sum(lines, (l) => Number(l.quantity ?? 0));
      summary = formatLineSummary(maps.products, lines);
      if (
        [
          'DISPATCH_INCIDENT',
          'REQUEST_RETURN',
          'ACCEPT_RETURN',
          'RESOLVE_LOSS',
          'RETIRO_PARCIAL_CONFIRMADO',
        ].includes(entry.type)
      ) {
        hasDifference = true;
      }
      if (entry.type === 'DISPATCH_INCIDENT' && detail.kind) {
        status = `Incidencia: ${String(detail.kind).replaceAll('_', ' ').toLowerCase()}`;
      }
    }

    const emergency = emergencyId ? maps.emergencies.get(emergencyId) : null;
    items.push({
      id: entry.id,
      at: entry.at,
      category: meta.category,
      categoryLabel: CATEGORY_LABELS[meta.category],
      type: entry.type,
      actionLabel: meta.label,
      code,
      trackCode,
      emergencyId,
      emergencyName: emergency?.name ?? null,
      origin,
      destination,
      summary: summary || meta.label,
      units,
      status,
      hasDifference,
      _search: [code, trackCode, origin, destination, summary, meta.label, emergency?.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
    });
  }

  return items.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
}

function getIndexed(snapshot) {
  let cached = indexedCache.get(snapshot);
  if (cached) return cached;

  const maps = buildMaps(snapshot);
  const transactions = buildTransactionsList(snapshot, maps);

  const cases = (snapshot.requests ?? []).map((request) => {
    const info = caseProgress(snapshot, request, maps);
    const publicCode = maps.requestCodes.get(request.id);
    const dispatchCodes = info.dispatches.map((x) => maps.dispatchCodes.get(x.id));
    const itemsSummary = formatLineSummary(maps.products, request.lines);
    return {
      code: publicCode,
      dispatchCodes,
      communeName: info.commune?.name ?? 'Comunidad',
      zone: info.commune?.zone ?? '',
      emergencyId: request.emergencyId ?? null,
      emergencyName: info.emergency?.name ?? null,
      stage: info.stage,
      stageLabel: info.stageLabel,
      stageBucket: info.stageBucket,
      progressPercent: info.progressPercent,
      state: info.state,
      createdAt: request.createdAt ?? null,
      updatedAt: info.updatedAt,
      itemsSummary,
      unitsRequested: info.unitsRequested,
      unitsCommitted: info.unitsCommitted,
      unitsDelivered: info.unitsDelivered,
      hasObservations: info.hasObservations,
      _search: [
        publicCode,
        ...dispatchCodes,
        info.commune?.name,
        info.commune?.zone,
        info.emergency?.name,
        itemsSummary,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
    };
  });
  cases.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

  const countsByCategory = {
    all: transactions.length,
    ingresos: 0,
    solicitudes: 0,
    aportes: 0,
    traslados: 0,
    entregas: 0,
    incidencias: 0,
  };
  for (const row of transactions) {
    if (countsByCategory[row.category] !== undefined) countsByCategory[row.category]++;
  }

  const countsByStage = { all: cases.length, open: 0, transit: 0, delivered: 0 };
  for (const row of cases) {
    if (countsByStage[row.stageBucket] !== undefined) countsByStage[row.stageBucket]++;
  }

  const emergencies = (snapshot.emergencies ?? []).map((em) => ({
    id: em.id,
    name: em.name,
    state: em.state,
    hazardType: em.hazardType ?? null,
    requestsCount: cases.filter((c) => c.emergencyId === em.id).length,
    deliveriesCount: snapshot.receipts.filter(
      (r) => r.final !== false && maps.requests.get(r.requestId)?.emergencyId === em.id,
    ).length,
  }));

  cached = { maps, transactions, cases, countsByCategory, countsByStage, emergencies };
  indexedCache.set(snapshot, cached);
  return cached;
}

function stripSearch(rows) {
  return rows.map(({ _search, ...rest }) => rest);
}

export function buildPublicSummary(snapshot) {
  const { cases, transactions, emergencies } = getIndexed(snapshot);
  const dispatchesActive = snapshot.dispatches.filter(
    (x) =>
      ['AUTORIZADO', 'EN_TRANSITO', 'LLEGADA_REGISTRADA', 'INTERRUMPIDO'].includes(x.state) &&
      !snapshot.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
  ).length;
  const dispatchesInTransit = snapshot.dispatches.filter((x) => x.state === 'EN_TRANSITO').length;
  const deliveriesConfirmed = snapshot.receipts.filter((r) => r.final !== false).length;

  return {
    updatedAt: transactions[0]?.at ?? cases[0]?.updatedAt ?? new Date().toISOString(),
    totals: {
      emergenciesActive: snapshot.emergencies.filter((e) => e.state === 'ACTIVA').length,
      requestsTotal: cases.length,
      requestsOpen: cases.filter((c) => c.stage < 5).length,
      requestsAttended: cases.filter(
        (c) => c.state === 'ENTREGADA' || c.state === 'CON_OBSERVACIONES',
      ).length,
      dispatchesActive,
      dispatchesInTransit,
      deliveriesConfirmed,
      unitsRequested: sum(cases, (c) => c.unitsRequested),
      unitsCommitted: sum(cases, (c) => c.unitsCommitted),
      unitsDelivered: sum(cases, (c) => c.unitsDelivered),
      communitiesReached: new Set(snapshot.requests.map((r) => r.communeId)).size,
      organizationsActive: snapshot.ngos.length,
      brigadesActive: snapshot.brigades.length,
      transactionsTotal: transactions.length,
    },
    emergencies,
    recentCases: stripSearch(cases.slice(0, 12)),
  };
}

export function queryPublicCases(snapshot, params = {}) {
  const { cases, countsByStage, emergencies } = getIndexed(snapshot);
  const stage =
    typeof params.stage === 'string' &&
    ALLOWED_CASE_STAGES.has(params.stage) &&
    params.stage !== 'all'
      ? params.stage
      : null;
  const emergencyId =
    typeof params.emergencyId === 'string' && params.emergencyId.trim()
      ? params.emergencyId.trim()
      : null;
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 60).toLowerCase() : '';

  const filtered = cases.filter((row) => {
    if (stage && row.stageBucket !== stage) return false;
    if (emergencyId && row.emergencyId !== emergencyId) return false;
    if (q && !row._search.includes(q)) return false;
    return true;
  });

  const requestedSize = Number.parseInt(String(params.pageSize ?? 12), 10) || 12;
  const pageSize = Math.min(48, Math.max(1, requestedSize));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(
    totalPages,
    Math.max(1, Number.parseInt(String(params.page ?? 1), 10) || 1),
  );
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  return {
    items: stripSearch(slice),
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      from: total === 0 ? 0 : start + 1,
      to: start + slice.length,
    },
    facets: {
      countsByStage,
      emergencies: emergencies.map(({ id, name, state }) => ({ id, name, state })),
    },
  };
}

export function buildPublicTracking(snapshot, rawCode) {
  const normalized = String(rawCode ?? '')
    .trim()
    .toUpperCase();
  if (!/^(?:ALV-[A-F0-9]{32}|(?:ALV|ENV)-[A-HJ-NP-Z2-9]{6})$/.test(normalized)) return null;
  const { maps, transactions } = getIndexed(snapshot);

  let request = maps.requestByPublicCode.get(normalized) ?? null;
  let matchedBy = 'request';
  let focusedDispatch = null;
  if (!request) {
    focusedDispatch = maps.dispatchByPublicCode.get(normalized) ?? null;
    if (!focusedDispatch) return null;
    request = maps.requests.get(focusedDispatch.requestId) ?? null;
    if (!request) return null;
    matchedBy = 'dispatch';
  }

  const publicCode = maps.requestCodes.get(request.id);
  const focusedDispatchCode = focusedDispatch ? maps.dispatchCodes.get(focusedDispatch.id) : null;
  const info = caseProgress(snapshot, request, maps);
  const allDispatches = snapshot.dispatches.filter((x) => x.requestId === request.id);
  const ngosInvolved = [
    ...new Set(info.assignments.map((a) => maps.ngos.get(a.ngoId)?.name).filter(Boolean)),
  ];
  const brigadesInvolved = [
    ...new Set(info.dispatches.map((x) => maps.brigades.get(x.brigadeId)?.name).filter(Boolean)),
  ];

  const firstCommittedAt =
    info.assignments
      .map((a) => a.createdAt)
      .filter(Boolean)
      .sort()[0] ?? null;
  const firstPreparedAt =
    info.assignments
      .map((a) => a.preparedAt)
      .filter(Boolean)
      .sort()[0] ?? null;
  const firstWithdrawnAt =
    info.dispatches
      .map((x) => x.withdrawnAt)
      .filter(Boolean)
      .sort()[0] ?? null;
  const firstArrivedAt =
    info.dispatches
      .map((x) => x.arrivedAt)
      .filter(Boolean)
      .sort()[0] ?? null;
  const lastConfirmedAt =
    info.finalReceipts
      .map((r) => r.confirmedAt)
      .filter(Boolean)
      .sort()
      .at(-1) ??
    info.receipts
      .map((r) => r.confirmedAt)
      .filter(Boolean)
      .sort()
      .at(-1) ??
    null;

  const formatPlaceText = (raw) => {
    const text = String(raw ?? '').trim();
    if (!text) return '';
    if (text !== text.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(text)) return text;
    const lower = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);
    return text
      .toLocaleLowerCase('es')
      .split(/\s+/)
      .map((word, idx) =>
        idx > 0 && lower.has(word) ? word : word.charAt(0).toLocaleUpperCase('es') + word.slice(1),
      )
      .join(' ');
  };
  const communeLabel = formatPlaceText(info.commune?.name) || 'Comunidad';

  const steps = [
    {
      step: 1,
      key: 'requested',
      title: 'Solicitud registrada',
      status: 'done',
      at: request.createdAt ?? null,
      detail: `${communeLabel} registró ${info.unitsRequested} unidades necesarias.`,
    },
    {
      step: 2,
      key: 'committed',
      title: 'Ayuda comprometida',
      status: info.hasCommitment ? 'done' : 'current',
      at: firstCommittedAt,
      detail: info.hasCommitment
        ? `${ngosInvolved.join(', ') || 'Organización aliada'} reservó ${info.unitsCommitted} de ${info.unitsRequested} unidades.`
        : 'Abierta para que una organización comprometa ayuda disponible.',
    },
    {
      step: 3,
      key: 'prepared',
      title: 'Lista para recoger',
      status: info.hasPrepared ? 'done' : info.hasCommitment ? 'current' : 'pending',
      at: firstPreparedAt,
      detail: info.hasPrepared
        ? `Preparada por ${ngosInvolved.join(', ') || 'organización aliada'}${brigadesInvolved.length ? ` · ${/^brigada\b/i.test(brigadesInvolved[0]) ? brigadesInvolved.join(', ') : `brigada ${brigadesInvolved.join(', ')}`}` : ''}.`
        : 'Pendiente de empaque y confirmación de salida.',
    },
    {
      step: 4,
      key: 'transit',
      title: 'En camino con brigada',
      status:
        info.hasConfirmed || info.hasArrival
          ? 'done'
          : info.hasInterrupted
            ? 'alert'
            : info.hasInTransit
              ? 'current'
              : info.hasPrepared
                ? 'current'
                : 'pending',
      at: firstArrivedAt ?? firstWithdrawnAt,
      detail: info.hasInterrupted
        ? `Incidencia reportada en ruta (${brigadesInvolved.join(', ') || 'Brigada'}).`
        : info.hasArrival
          ? `${brigadesInvolved.join(', ') || 'Brigada'} registró llegada al punto comunitario.`
          : info.hasInTransit
            ? `${brigadesInvolved.join(', ') || 'Brigada'} retiró la carga y va en camino.`
            : brigadesInvolved.length
              ? `${brigadesInvolved.join(', ')} aceptó el traslado y está por retirar la carga.`
              : 'Esperando que una brigada asuma y retire la carga.',
    },
    {
      step: 5,
      key: 'confirmed',
      title: 'Confirmado por comunidad',
      status: info.hasConfirmed
        ? info.hasObservations
          ? 'alert'
          : 'done'
        : info.hasArrival
          ? 'current'
          : 'pending',
      at: lastConfirmedAt,
      detail: info.hasConfirmed
        ? `${communeLabel === 'Comunidad' ? 'La comunidad' : communeLabel} confirmó ${info.unitsDelivered} unidades conformes${info.hasObservations ? ' con observaciones registradas' : ''}.`
        : info.receipts.length
          ? 'La comunidad registró un conteo parcial. Falta la confirmación final.'
          : info.hasArrival
            ? 'La ayuda llegó al punto; pendiente de conteo y confirmación comunitaria.'
            : 'Se cerrará cuando el representante comunitario confirme lo recibido.',
    },
  ];

  const items = info.rows.map((line) => {
    const product = maps.products.get(line.productId);
    const differences = sum(info.receipts, (r) => {
      const rl = r.lines.find((item) => item.productId === line.productId);
      return rl ? Number(rl.damaged ?? 0) + Number(rl.wrong ?? 0) + Number(rl.missing ?? 0) : 0;
    });
    return {
      productId: line.productId,
      name: product?.name ?? line.productId,
      unit: product?.unit ?? 'unidad',
      requested: line.requested,
      committed: line.approved,
      withdrawn: line.withdrawn,
      confirmed: line.received,
      differences,
      pending: line.unsatisfied,
    };
  });

  const dispatches = allDispatches.map((x) => {
    const receipt = snapshot.receipts.find((r) => r.dispatchId === x.id);
    const ngo = maps.ngos.get(x.ngoId);
    const brigade = maps.brigades.get(x.brigadeId);
    return {
      code: maps.dispatchCodes.get(x.id),
      state: x.state,
      stateLabel:
        receipt && receipt.final !== false
          ? receipt.state === 'CON_OBSERVACIONES'
            ? 'Recibido con observaciones'
            : 'Recibido conforme'
          : receipt
            ? 'Conteo parcial registrado'
            : (DISPATCH_STATE_LABELS[x.state] ?? x.state),
      ngoName: ngo?.name ?? 'Organización',
      brigadeName: brigade?.name ?? 'Brigada',
      acceptedAt: x.acceptedAt ?? null,
      withdrawnAt: x.withdrawnAt ?? null,
      arrivedAt: x.arrivedAt ?? null,
      confirmedAt: receipt?.final === false ? null : (receipt?.confirmedAt ?? null),
      receiptState: receipt?.state ?? null,
      hasEvidence: Boolean(receipt?.evidence || receipt?.evidenceName),
      incidentsCount: (x.incidents ?? []).length,
      returnsCount: (x.returns ?? []).length,
      lossesCount: (x.losses ?? []).length,
      lines: (x.lines ?? []).map((line) => ({
        productId: line.productId,
        name: maps.products.get(line.productId)?.name ?? line.productId,
        unit: maps.products.get(line.productId)?.unit ?? 'unidad',
        quantity: line.quantity,
      })),
    };
  });

  const relatedCodes = new Set([
    publicCode,
    ...allDispatches.map((x) => maps.dispatchCodes.get(x.id)),
  ]);
  const timeline = stripSearch(
    transactions
      .filter((tx) => relatedCodes.has(tx.trackCode) || relatedCodes.has(tx.code))
      .slice(0, 15),
  );

  return {
    matchedBy,
    queriedCode: normalized,
    focusedDispatchCode,
    code: publicCode,
    communeName: info.commune?.name ?? 'Comunidad',
    zone: info.commune?.zone ?? '',
    emergencyId: request.emergencyId ?? null,
    emergencyName: info.emergency?.name ?? null,
    emergencyState: info.emergency?.state ?? null,
    stage: info.stage,
    stageLabel: info.stageLabel,
    progressPercent: info.progressPercent,
    state: info.state,
    createdAt: request.createdAt ?? null,
    updatedAt: info.updatedAt,
    unitsRequested: info.unitsRequested,
    unitsCommitted: info.unitsCommitted,
    unitsWithdrawn: info.unitsWithdrawn,
    unitsDelivered: info.unitsDelivered,
    steps,
    items,
    dispatches,
    timeline,
  };
}

export function queryPublicTransactions(snapshot, params = {}) {
  const { transactions, countsByCategory, emergencies } = getIndexed(snapshot);
  const category =
    typeof params.category === 'string' &&
    ALLOWED_CATEGORIES.has(params.category) &&
    params.category !== 'all'
      ? params.category
      : null;
  const emergencyId =
    typeof params.emergencyId === 'string' && params.emergencyId.trim()
      ? params.emergencyId.trim()
      : null;
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 60).toLowerCase() : '';

  const filtered = transactions.filter((row) => {
    if (category && row.category !== category) return false;
    if (emergencyId && row.emergencyId !== emergencyId) return false;
    if (q && !row._search.includes(q)) return false;
    return true;
  });

  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(String(params.pageSize ?? 20), 10) || 20),
  );
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(
    totalPages,
    Math.max(1, Number.parseInt(String(params.page ?? 1), 10) || 1),
  );
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  return {
    items: stripSearch(slice),
    filteredTotal: total,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      from: total === 0 ? 0 : start + 1,
      to: start + slice.length,
    },
    facets: {
      countsByCategory,
      emergencies: emergencies.map(({ id, name, state }) => ({ id, name, state })),
    },
    csvRows: filtered.slice(0, 2000),
  };
}

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function transactionsToCsv(rows) {
  const header = [
    'Fecha y hora',
    'Categoría',
    'Movimiento',
    'Código público',
    'Seguimiento',
    'Emergencia',
    'Origen',
    'Destino',
    'Detalle',
    'Unidades',
    'Estado',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.at,
        row.categoryLabel,
        row.actionLabel,
        row.code ?? '',
        row.trackCode ?? '',
        row.emergencyName ?? '',
        row.origin ?? '',
        row.destination ?? '',
        row.summary ?? '',
        row.units ?? 0,
        row.status ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
