import { balance, sum } from './domain-core.mjs';

const CATEGORY_LABELS = {
  ingresos: 'Ingreso de stock',
  solicitudes: 'Solicitud',
  aportes: 'Aporte ONG',
  traslados: 'Traslado',
  entregas: 'Entrega confirmada',
  incidencias: 'Incidencia / conciliación',
};

const AUDIT_PUBLIC_MAP = {
  INGRESO_INVENTARIO: { category: 'ingresos', label: 'Ingreso de stock en almacén' },
  AJUSTE_INVENTARIO: { category: 'ingresos', label: 'Ajuste verificado de inventario' },
  DEVOLUCION_FISICA_INVENTARIO: { category: 'incidencias', label: 'Devolución reingresada a cuarentena' },
  SOLICITUD_PRESENTADA: { category: 'solicitudes', label: 'Solicitud comunitaria registrada' },
  SOLICITUD_CORREGIDA: { category: 'solicitudes', label: 'Solicitud actualizada por comunidad' },
  PROPUESTA_APROBADA_Y_RESERVADA: { category: 'aportes', label: 'Aporte aprobado y reservado' },
  APORTE_ELEGIDO_Y_RESERVADO: { category: 'aportes', label: 'Aporte comprometido y reservado' },
  APORTE_PREPARADO: { category: 'aportes', label: 'Carga preparada para recojo' },
  RESERVA_LIBERADA: { category: 'incidencias', label: 'Reserva liberada' },
  ENTREGA_ASUMIDA: { category: 'traslados', label: 'Brigada asumió el traslado' },
  ASIGNACION_ANTERIOR_ACEPTADA: { category: 'traslados', label: 'Brigada aceptó el traslado' },
  RETIRO_COMPLETO_CONFIRMADO: { category: 'traslados', label: 'Carga retirada del almacén' },
  RETIRO_PARCIAL_CONFIRMADO: { category: 'traslados', label: 'Retiro parcial en almacén' },
  LLEGADA_REGISTRADA: { category: 'traslados', label: 'Llegada registrada en destino' },
  ACCEPT_HANDOFF: { category: 'traslados', label: 'Custodia transferida entre brigadas' },
  RESUME_DISPATCH: { category: 'traslados', label: 'Traslado reanudado' },
  RECEPCION_CONFORME: { category: 'entregas', label: 'Entrega confirmada conforme' },
  RECEPCION_CON_OBSERVACIONES: { category: 'entregas', label: 'Entrega confirmada con observaciones' },
  RECEPCION_PARCIAL: { category: 'entregas', label: 'Conteo parcial de entrega registrado' },
  DISPATCH_INCIDENT: { category: 'incidencias', label: 'Incidencia reportada en ruta' },
  REQUEST_RETURN: { category: 'incidencias', label: 'Devolución solicitada por brigada' },
  ACCEPT_RETURN: { category: 'incidencias', label: 'Devolución verificada por ONG' },
  RESOLVE_LOSS: { category: 'incidencias', label: 'Diferencia o pérdida conciliada' },
};

const DISPATCH_STATE_LABELS = {
  AUTORIZADO: 'En almacén · por retirar',
  EN_TRANSITO: 'En camino con brigada',
  LLEGADA_REGISTRADA: 'Llegó · esperando confirmación',
  INTERRUMPIDO: 'Traslado interrumpido',
  RETIRO_IMPOSIBLE: 'Retiro no realizado',
  DEVUELTO: 'Carga devuelta a almacén',
  CONCILIADO: 'Cerrado y conciliado',
  CANCELADO: 'Traslado cancelado',
};

function indexBy(rows) {
  return new Map((rows ?? []).map(row => [row.id, row]));
}

function formatLineSummary(productsById, lines) {
  if (!Array.isArray(lines) || !lines.length) return '';
  return lines
    .filter(line => (line.quantity ?? line.conforming ?? 0) > 0)
    .map(line => {
      const product = productsById.get(line.productId);
      const qty = line.quantity ?? line.conforming ?? 0;
      return `${qty} ${product?.name ?? line.productId}`;
    })
    .join(', ');
}

function caseProgress(snapshot, request, maps) {
  const rows = balance(snapshot, request);
  const assignments = snapshot.assignments.filter(a => a.requestId === request.id && a.state !== 'LIBERADA' && a.state !== 'CANCELADA');
  const dispatches = snapshot.dispatches.filter(x => x.requestId === request.id && !['CANCELADO', 'RETIRO_IMPOSIBLE'].includes(x.state));
  const receipts = snapshot.receipts.filter(r => r.requestId === request.id);
  const finalReceipts = receipts.filter(r => r.final !== false);

  const unitsRequested = sum(rows, l => l.requested);
  const unitsCommitted = sum(rows, l => l.approved);
  const unitsWithdrawn = sum(rows, l => l.withdrawn);
  const unitsDelivered = sum(rows, l => l.received);

  const hasCommitment = unitsCommitted > 0 || assignments.length > 0;
  const hasPrepared = assignments.some(a => Boolean(a.preparedAt)) || dispatches.length > 0;
  const hasInTransit = dispatches.some(x => Boolean(x.withdrawnAt) || ['EN_TRANSITO', 'LLEGADA_REGISTRADA', 'CONCILIADO'].includes(x.state));
  const hasArrival = dispatches.some(x => Boolean(x.arrivedAt) || x.state === 'LLEGADA_REGISTRADA') || receipts.length > 0;
  const hasConfirmed = finalReceipts.length > 0 || (unitsRequested > 0 && unitsDelivered >= unitsRequested);
  const hasInterrupted = dispatches.some(x => x.state === 'INTERRUMPIDO');
  const hasObservations = finalReceipts.some(r => r.state === 'CON_OBSERVACIONES');

  let stage = 1;
  let stageLabel = 'Solicitud registrada';
  let state = 'PRESENTADA';
  if (hasConfirmed && unitsDelivered >= unitsRequested) {
    stage = 5;
    stageLabel = hasObservations ? 'Entregada con observaciones' : 'Entregada y confirmada';
    state = hasObservations ? 'CON_OBSERVACIONES' : 'ENTREGADA';
  } else if (hasConfirmed || receipts.length > 0) {
    stage = 5;
    stageLabel = 'Entrega parcial confirmada';
    state = 'PARCIAL';
  } else if (hasInterrupted) {
    stage = 4;
    stageLabel = 'Traslado con incidencia en ruta';
    state = 'INTERRUMPIDO';
  } else if (hasArrival) {
    stage = 4;
    stageLabel = 'Llegó · esperando confirmación';
    state = 'LLEGADA_REGISTRADA';
  } else if (hasInTransit) {
    stage = 4;
    stageLabel = 'En camino con brigada';
    state = 'EN_TRANSITO';
  } else if (hasPrepared) {
    stage = 3;
    stageLabel = dispatches.length ? 'Asignada a brigada · lista para retiro' : 'Preparada en almacén';
    state = 'PREPARADA';
  } else if (hasCommitment) {
    stage = 2;
    stageLabel = 'Aporte comprometido por ONG';
    state = 'EN_ATENCION';
  }

  const timestamps = [
    request.createdAt,
    ...assignments.map(a => a.preparedAt || a.createdAt),
    ...dispatches.flatMap(x => [x.acceptedAt, x.withdrawnAt, x.arrivedAt, x.createdAt]),
    ...receipts.map(r => r.confirmedAt),
  ].filter(Boolean).sort();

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
    state,
    updatedAt: timestamps.at(-1) ?? request.createdAt ?? null,
  };
}

function buildMaps(snapshot) {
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
  };
}

export function buildPublicTransactions(snapshot) {
  const maps = buildMaps(snapshot);
  const items = [];

  for (const entry of snapshot.audit ?? []) {
    const meta = AUDIT_PUBLIC_MAP[entry.type];
    if (!meta) continue;
    const detail = entry.detail ?? {};

    let code = null;
    let trackCode = null;
    let emergencyId = null;
    let origin = null;
    let destination = null;
    let units = 0;
    let summary = '';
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
      destination = warehouse?.name ?? 'Almacén registrado';
      code = detail.dispatchId ? (maps.dispatches.get(detail.dispatchId)?.code ?? null) : null;
      trackCode = code;
      if (detail.dispatchId) {
        const dispatch = maps.dispatches.get(detail.dispatchId);
        const req = dispatch ? maps.requests.get(dispatch.requestId) : null;
        emergencyId = req?.emergencyId ?? null;
      }
      const sign = entry.type === 'AJUSTE_INVENTARIO' && Number(detail.delta) < 0 ? '-' : '+';
      summary = product ? `${sign}${qty} ${product.name} (${product.unit})` : `${sign}${qty} unidades`;
      if (entry.type === 'DEVOLUCION_FISICA_INVENTARIO') hasDifference = true;
    } else if (entry.type === 'SOLICITUD_PRESENTADA' || entry.type === 'SOLICITUD_CORREGIDA') {
      const req = maps.requests.get(entry.objectId);
      if (!req) continue;
      const commune = maps.communes.get(req.communeId);
      code = req.code;
      trackCode = req.code;
      emergencyId = req.emergencyId ?? null;
      origin = commune?.name ?? 'Comunidad';
      destination = commune?.zone ? `${commune.name} · ${commune.zone}` : origin;
      const lines = detail.lines ?? req.lines ?? [];
      units = sum(lines, l => Number(l.quantity ?? 0));
      summary = formatLineSummary(maps.products, lines);
    } else if (['PROPUESTA_APROBADA_Y_RESERVADA', 'APORTE_ELEGIDO_Y_RESERVADO', 'APORTE_PREPARADO', 'RESERVA_LIBERADA'].includes(entry.type)) {
      const assignment = maps.assignments.get(entry.objectId);
      const req = assignment ? maps.requests.get(assignment.requestId) : maps.requests.get(detail.requestId);
      if (!req) continue;
      const ngo = maps.ngos.get(assignment?.ngoId ?? entry.entityId);
      const commune = maps.communes.get(req.communeId);
      code = req.code;
      trackCode = req.code;
      emergencyId = req.emergencyId ?? null;
      origin = ngo?.name ?? 'Organización';
      destination = commune?.name ?? 'Comunidad';
      const lines = detail.lines ?? assignment?.lines ?? [];
      units = sum(lines, l => Number(l.quantity ?? 0));
      summary = formatLineSummary(maps.products, lines);
      if (entry.type === 'RESERVA_LIBERADA') hasDifference = true;
    } else if (['RECEPCION_CONFORME', 'RECEPCION_CON_OBSERVACIONES', 'RECEPCION_PARCIAL'].includes(entry.type)) {
      const receipt = maps.receipts.get(entry.objectId);
      const dispatch = maps.dispatches.get(detail.dispatchId ?? receipt?.dispatchId);
      const req = dispatch ? maps.requests.get(dispatch.requestId) : (receipt ? maps.requests.get(receipt.requestId) : null);
      if (!dispatch || !req) continue;
      const brigade = maps.brigades.get(dispatch.brigadeId);
      const commune = maps.communes.get(req.communeId);
      code = dispatch.code;
      trackCode = req.code;
      emergencyId = req.emergencyId ?? null;
      origin = brigade?.name ?? 'Brigada';
      destination = commune?.name ?? 'Comunidad';
      const lines = detail.lines ?? receipt?.lines ?? [];
      const conforming = sum(lines, l => Number(l.conforming ?? 0));
      const diff = sum(lines, l => Number(l.damaged ?? 0) + Number(l.wrong ?? 0) + Number(l.missing ?? 0));
      units = conforming;
      hasDifference = diff > 0 || entry.type === 'RECEPCION_CON_OBSERVACIONES';
      summary = lines
        .map(l => {
          const name = maps.products.get(l.productId)?.name ?? l.productId;
          const issues = Number(l.damaged ?? 0) + Number(l.wrong ?? 0) + Number(l.missing ?? 0);
          return issues > 0 ? `${l.conforming} ${name} conformes (${issues} con diferencia)` : `${l.conforming} ${name} conformes`;
        })
        .join(', ');
    } else {
      const dispatch = maps.dispatches.get(entry.objectId);
      const req = dispatch ? maps.requests.get(dispatch.requestId) : null;
      if (!dispatch || !req) continue;
      const ngo = maps.ngos.get(dispatch.ngoId);
      const brigade = maps.brigades.get(dispatch.brigadeId);
      const commune = maps.communes.get(req.communeId);
      code = dispatch.code;
      trackCode = req.code;
      emergencyId = req.emergencyId ?? null;
      origin = ['ACCEPT_RETURN', 'RESOLVE_LOSS'].includes(entry.type) ? (ngo?.name ?? 'Organización') : (brigade?.name ?? 'Brigada');
      destination = ['REQUEST_RETURN', 'ACCEPT_RETURN'].includes(entry.type)
        ? (maps.warehouses.get(dispatch.warehouseId)?.name ?? ngo?.name ?? 'Almacén')
        : (commune?.name ?? 'Comunidad');
      const lines = detail.lines ?? dispatch.lines ?? [];
      units = sum(lines, l => Number(l.quantity ?? 0));
      summary = formatLineSummary(maps.products, lines);
      if (['DISPATCH_INCIDENT', 'REQUEST_RETURN', 'ACCEPT_RETURN', 'RESOLVE_LOSS', 'RETIRO_PARCIAL_CONFIRMADO'].includes(entry.type)) {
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
    });
  }

  return items.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
}

export function buildPublicSummary(snapshot) {
  const maps = buildMaps(snapshot);
  const transactions = buildPublicTransactions(snapshot);

  const cases = (snapshot.requests ?? []).map(request => {
    const info = caseProgress(snapshot, request, maps);
    return {
      code: request.code,
      dispatchCodes: info.dispatches.map(x => x.code),
      communeName: info.commune?.name ?? 'Comunidad',
      zone: info.commune?.zone ?? '',
      emergencyId: request.emergencyId ?? null,
      emergencyName: info.emergency?.name ?? null,
      stage: info.stage,
      stageLabel: info.stageLabel,
      state: info.state,
      createdAt: request.createdAt ?? null,
      updatedAt: info.updatedAt,
      itemsSummary: formatLineSummary(maps.products, request.lines),
      unitsRequested: info.unitsRequested,
      unitsCommitted: info.unitsCommitted,
      unitsDelivered: info.unitsDelivered,
      hasObservations: info.hasObservations,
    };
  });

  cases.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

  const dispatchesActive = snapshot.dispatches.filter(x =>
    ['AUTORIZADO', 'EN_TRANSITO', 'LLEGADA_REGISTRADA', 'INTERRUMPIDO'].includes(x.state) &&
    !snapshot.receipts.some(r => r.dispatchId === x.id && r.final !== false)
  ).length;
  const dispatchesInTransit = snapshot.dispatches.filter(x => x.state === 'EN_TRANSITO').length;
  const deliveriesConfirmed = snapshot.receipts.filter(r => r.final !== false).length;

  const emergencies = (snapshot.emergencies ?? []).map(em => ({
    id: em.id,
    name: em.name,
    state: em.state,
    hazardType: em.hazardType ?? null,
    requestsCount: cases.filter(c => c.emergencyId === em.id).length,
    deliveriesCount: snapshot.receipts.filter(r => r.final !== false && maps.requests.get(r.requestId)?.emergencyId === em.id).length,
  }));

  return {
    updatedAt: transactions[0]?.at ?? cases[0]?.updatedAt ?? new Date().toISOString(),
    totals: {
      emergenciesActive: snapshot.emergencies.filter(e => e.state === 'ACTIVA').length,
      requestsTotal: cases.length,
      requestsOpen: cases.filter(c => c.stage < 5).length,
      requestsAttended: cases.filter(c => c.state === 'ENTREGADA' || c.state === 'CON_OBSERVACIONES').length,
      dispatchesActive,
      dispatchesInTransit,
      deliveriesConfirmed,
      unitsRequested: sum(cases, c => c.unitsRequested),
      unitsCommitted: sum(cases, c => c.unitsCommitted),
      unitsDelivered: sum(cases, c => c.unitsDelivered),
      communitiesReached: new Set(snapshot.requests.map(r => r.communeId)).size,
      organizationsActive: snapshot.ngos.length,
      brigadesActive: snapshot.brigades.length,
      transactionsTotal: transactions.length,
    },
    emergencies,
    recentCases: cases.slice(0, 12),
  };
}

export function buildPublicTracking(snapshot, rawCode) {
  const normalized = String(rawCode ?? '').trim().toUpperCase();
  if (!normalized || normalized.length > 40) return null;
  const maps = buildMaps(snapshot);

  let request = snapshot.requests.find(r => r.code?.toUpperCase() === normalized);
  let matchedBy = 'request';
  let focusedDispatch = null;
  if (!request) {
    focusedDispatch = snapshot.dispatches.find(x => x.code?.toUpperCase() === normalized);
    if (!focusedDispatch) return null;
    request = maps.requests.get(focusedDispatch.requestId);
    if (!request) return null;
    matchedBy = 'dispatch';
  }

  const info = caseProgress(snapshot, request, maps);
  const allDispatches = snapshot.dispatches.filter(x => x.requestId === request.id);
  const ngosInvolved = [...new Set(info.assignments.map(a => maps.ngos.get(a.ngoId)?.name).filter(Boolean))];
  const warehousesInvolved = [...new Set(info.assignments.map(a => maps.warehouses.get(a.warehouseId)?.name).filter(Boolean))];
  const brigadesInvolved = [...new Set(info.dispatches.map(x => maps.brigades.get(x.brigadeId)?.name).filter(Boolean))];

  const firstCommittedAt = info.assignments.map(a => a.createdAt).filter(Boolean).sort()[0] ?? null;
  const firstPreparedAt = info.assignments.map(a => a.preparedAt).filter(Boolean).sort()[0] ?? null;
  const firstWithdrawnAt = info.dispatches.map(x => x.withdrawnAt).filter(Boolean).sort()[0] ?? null;
  const firstArrivedAt = info.dispatches.map(x => x.arrivedAt).filter(Boolean).sort()[0] ?? null;
  const lastConfirmedAt = info.finalReceipts.map(r => r.confirmedAt).filter(Boolean).sort().at(-1)
    ?? info.receipts.map(r => r.confirmedAt).filter(Boolean).sort().at(-1)
    ?? null;

  const steps = [
    {
      step: 1,
      key: 'requested',
      title: 'Solicitud registrada',
      status: 'done',
      at: request.createdAt ?? null,
      detail: `${info.commune?.name ?? 'Comunidad'} registró ${info.unitsRequested} unidades necesarias.`,
    },
    {
      step: 2,
      key: 'committed',
      title: 'Aporte comprometido',
      status: info.hasCommitment ? 'done' : 'current',
      at: firstCommittedAt,
      detail: info.hasCommitment
        ? `${ngosInvolved.join(', ') || 'Organización aliada'} reservó ${info.unitsCommitted} de ${info.unitsRequested} unidades.`
        : 'Abierta para que una organización comprometa stock real.',
    },
    {
      step: 3,
      key: 'prepared',
      title: 'Preparado en almacén',
      status: info.hasPrepared ? 'done' : info.hasCommitment ? 'current' : 'pending',
      at: firstPreparedAt,
      detail: info.hasPrepared
        ? `Carga preparada en ${warehousesInvolved.join(', ') || 'almacén'}${brigadesInvolved.length ? ` · asignada a ${brigadesInvolved.join(', ')}` : ''}.`
        : 'Pendiente de empaque y confirmación de disponibilidad en almacén.',
    },
    {
      step: 4,
      key: 'transit',
      title: 'En camino con brigada',
      status: info.hasConfirmed || info.hasArrival ? 'done' : info.hasInterrupted ? 'alert' : info.hasInTransit ? 'current' : info.hasPrepared ? 'current' : 'pending',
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
      status: info.hasConfirmed ? (info.hasObservations ? 'alert' : 'done') : info.hasArrival ? 'current' : 'pending',
      at: lastConfirmedAt,
      detail: info.hasConfirmed
        ? `${info.commune?.name ?? 'La comunidad'} confirmó ${info.unitsDelivered} unidades conformes${info.hasObservations ? ' con observaciones registradas' : ''}.`
        : info.hasArrival
          ? 'La ayuda llegó al punto; pendiente de conteo y confirmación comunitaria.'
          : 'Se cerrará cuando el representante comunitario confirme lo recibido.',
    },
  ];

  const items = info.rows.map(line => {
    const product = maps.products.get(line.productId);
    const differences = sum(info.receipts, r => {
      const rl = r.lines.find(item => item.productId === line.productId);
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

  const dispatches = allDispatches.map(x => {
    const receipt = snapshot.receipts.find(r => r.dispatchId === x.id);
    const ngo = maps.ngos.get(x.ngoId);
    const warehouse = maps.warehouses.get(x.warehouseId);
    const brigade = maps.brigades.get(x.brigadeId);
    return {
      code: x.code,
      state: x.state,
      stateLabel: receipt && receipt.final !== false
        ? (receipt.state === 'CON_OBSERVACIONES' ? 'Recibido con observaciones' : 'Recibido conforme')
        : (DISPATCH_STATE_LABELS[x.state] ?? x.state),
      ngoName: ngo?.name ?? 'Organización',
      warehouseName: warehouse?.name ?? 'Almacén',
      brigadeName: brigade?.name ?? 'Brigada',
      acceptedAt: x.acceptedAt ?? null,
      withdrawnAt: x.withdrawnAt ?? null,
      arrivedAt: x.arrivedAt ?? null,
      confirmedAt: receipt?.confirmedAt ?? null,
      receiptState: receipt?.state ?? null,
      hasEvidence: Boolean(receipt?.evidence || receipt?.evidenceName),
      incidentsCount: (x.incidents ?? []).length,
      returnsCount: (x.returns ?? []).length,
      lossesCount: (x.losses ?? []).length,
      lines: (x.lines ?? []).map(line => ({
        productId: line.productId,
        name: maps.products.get(line.productId)?.name ?? line.productId,
        unit: maps.products.get(line.productId)?.unit ?? 'unidad',
        quantity: line.quantity,
      })),
    };
  });

  const relatedCodes = new Set([request.code, ...allDispatches.map(x => x.code)]);
  const timeline = buildPublicTransactions(snapshot).filter(tx => relatedCodes.has(tx.trackCode) || relatedCodes.has(tx.code));

  return {
    matchedBy,
    queriedCode: normalized,
    focusedDispatchCode: focusedDispatch?.code ?? null,
    code: request.code,
    communeName: info.commune?.name ?? 'Comunidad',
    zone: info.commune?.zone ?? '',
    emergencyId: request.emergencyId ?? null,
    emergencyName: info.emergency?.name ?? null,
    emergencyState: info.emergency?.state ?? null,
    stage: info.stage,
    stageLabel: info.stageLabel,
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
  const all = buildPublicTransactions(snapshot);
  const category = typeof params.category === 'string' && params.category !== 'all' ? params.category : null;
  const emergencyId = typeof params.emergencyId === 'string' && params.emergencyId.trim() ? params.emergencyId.trim() : null;
  const q = typeof params.q === 'string' ? params.q.trim().toLowerCase() : '';

  const countsByCategory = { all: all.length, ingresos: 0, solicitudes: 0, aportes: 0, traslados: 0, entregas: 0, incidencias: 0 };
  for (const row of all) {
    if (countsByCategory[row.category] !== undefined) countsByCategory[row.category]++;
  }

  const filtered = all.filter(row => {
    if (category && row.category !== category) return false;
    if (emergencyId && row.emergencyId !== emergencyId) return false;
    if (q) {
      const hay = [row.code, row.trackCode, row.origin, row.destination, row.summary, row.actionLabel, row.emergencyName]
        .filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(params.pageSize ?? 25), 10) || 25));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, Number.parseInt(String(params.page ?? 1), 10) || 1));
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    filteredTotal: total,
    pagination: { page, pageSize, total, totalPages },
    facets: {
      countsByCategory,
      emergencies: (snapshot.emergencies ?? []).map(e => ({ id: e.id, name: e.name, state: e.state })),
    },
    csvRows: filtered.slice(0, 2000),
  };
}

function csvCell(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function transactionsToCsv(rows) {
  const header = ['Fecha y hora', 'Categoría', 'Movimiento', 'Código', 'Seguimiento', 'Emergencia', 'Origen', 'Destino', 'Detalle', 'Unidades', 'Estado'];
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push([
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
    ].map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
