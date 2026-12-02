import {
  audit,
  fail,
  now,
  id,
  owned,
  requireRole,
  eligibleLot,
  custodyLines,
  movementTotal,
} from './domain-core.mjs';
import { eligibleBrigade } from './responder-access.mjs';

export const transportCommands = new Set([
  'WITHDRAW',
  'ARRIVE',
  'RECEIVE',
  'REASSIGN_DISPATCH',
  'VERIFY_ROUTE',
  'DISPATCH_INCIDENT',
  'RESUME_DISPATCH',
  'OFFER_HANDOFF',
  'ACCEPT_HANDOFF',
  'REQUEST_RETURN',
  'ACCEPT_RETURN',
  'RESOLVE_LOSS',
]);

function event(user, body, extra = {}) {
  return {
    id: id(),
    at: now(),
    userId: user.id,
    reason: body.reason ?? '',
    location: body.location ?? '',
    ...extra,
  };
}
function checkQuantities(lines, allowed, requireAll = false) {
  if (
    !Array.isArray(lines) ||
    !lines.length ||
    new Set(lines.map((l) => l.productId)).size !== lines.length ||
    (requireAll && lines.length !== allowed.length) ||
    lines.some((l) => !allowed.some((a) => a.productId === l.productId && l.quantity <= a.quantity))
  )
    fail('Las cantidades no corresponden a la carga disponible.', 409);
}
function recentRoute(d, dispatch) {
  if (dispatch.routeVerification?.available === false)
    fail('El recorrido fue reportado bloqueado.', 409);
  if (
    d.simulatedOperations === false &&
    (!dispatch.routeVerification?.available ||
      Date.now() - Date.parse(dispatch.routeVerification.at) >
        (d.transportPolicy?.routeValidityMinutes ?? 60) * 60000)
  )
    fail(
      'Brigada debe verificar la transitabilidad actual antes de salir; el mapa precalculado no la acredita.',
      409,
    );
}
function refreshCustody(d, x) {
  x.custody = {
    holder: custodyLines(d, x).some((l) => l.quantity > 0) ? x.brigadeId : null,
    location: x.lastLocation ?? null,
    lines: custodyLines(d, x),
    updatedAt: now(),
  };
}

export function executeTransport(d, user, type, body, suggestedRoute) {
  const ngoCommands = ['REASSIGN_DISPATCH', 'ACCEPT_RETURN', 'RESOLVE_LOSS'];
  const role = type === 'RECEIVE' ? 'COM' : ngoCommands.includes(type) ? 'ONG' : 'BRI';
  requireRole(user, role);
  const x =
    type === 'ACCEPT_HANDOFF'
      ? d.dispatches.find((x) => x.id === body.id && x.pendingHandoff?.brigadeId === user.entityId)
      : owned(
          d.dispatches,
          body.id,
          user,
          role === 'COM' ? 'communeId' : role === 'ONG' ? 'ngoId' : 'brigadeId',
        );
  if (!x) fail('No se encontró un despacho accesible.', 404);
  if (role === 'BRI' && !x.withdrawnAt && !x.acceptedAt)
    fail('Tu brigada debe asumir la entrega antes de operar el retiro.', 409);
  const assignment = d.assignments.find((a) => a.id === x.assignmentId);
  const request = d.requests.find((r) => r.id === x.requestId);
  if (d.emergencies.find((e) => e.id === request.emergencyId)?.state === 'FINALIZADA')
    fail('El informe final ya fue publicado.', 409);
  if (
    d.receipts.some((r) => r.dispatchId === x.id && r.final !== false) &&
    !custodyLines(d, x).some((l) => l.quantity > 0)
  )
    fail('El despacho ya fue recibido y no conserva carga pendiente.', 409);
  if (['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state))
    fail('El despacho ya está cerrado.', 409);
  if (x.pendingHandoff && !['ACCEPT_HANDOFF', 'DISPATCH_INCIDENT'].includes(type))
    fail('Resuelve la transferencia de custodia pendiente.', 409);
  if (x.pendingReturn && !['ACCEPT_RETURN', 'DISPATCH_INCIDENT'].includes(type))
    fail('Resuelve la devolución física pendiente.', 409);
  if (type === 'VERIFY_ROUTE') {
    if (!['AUTORIZADO', 'INTERRUMPIDO', 'EN_TRANSITO'].includes(x.state))
      fail('Este estado no admite revisión de ruta.', 409);
    x.routeVerification = event(user, body, { available: body.available, source: body.source });
    if (!body.available && x.withdrawnAt) {
      x.resumeState = x.state === 'INTERRUMPIDO' ? x.resumeState : x.state;
      x.state = 'INTERRUMPIDO';
    }
    x.lastLocation = body.location;
  } else if (type === 'REASSIGN_DISPATCH') {
    fail('La ONG no puede asignar brigadas.', 403);
  } else if (type === 'WITHDRAW') {
    if (!['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state) || x.withdrawnAt)
      fail('El retiro ya fue confirmado o el estado no permite retirarlo.', 409);
    const quantities = body.lines ?? (body.complete === true ? x.lines : null);
    if (!quantities)
      fail('Verifica los productos y confirma el retiro.', 422, {
        complete: 'Verificación obligatoria.',
      });
    checkQuantities(quantities, x.lines, true);
    const partial = quantities.some(
      (l) => l.quantity !== x.lines.find((a) => a.productId === l.productId).quantity,
    );
    if (partial && !body.reason)
      fail('Explica por qué el retiro fue parcial o imposible.', 422, {
        reason: 'Motivo obligatorio.',
      });
    const withdrawing = quantities.some((l) => l.quantity > 0);
    if (withdrawing && !assignment.preparedAt)
      fail('La ONG debe confirmar la preparación actual antes del retiro.', 409);
    if (withdrawing) {
      if (x.state === 'INTERRUMPIDO') fail('Reanuda el despacho antes de retirar.', 409);
      recentRoute(d, x);
      if (!suggestedRoute(d, x).available && !x.routeVerification?.available)
        fail('No hay un recorrido disponible. La ayuda sigue reservada.', 409);
    }
    x.authorizedLines = structuredClone(x.lines);
    for (const line of assignment.lines) {
      let remaining = quantities.find((l) => l.productId === line.productId).quantity;
      for (const allocation of line.allocations) {
        const lot = d.lots.find((l) => l.id === allocation.lotId),
          amount = Math.min(remaining, allocation.quantity);
        if (amount && !eligibleLot(lot))
          fail('El inventario requiere revisión antes del retiro.', 409);
        if (lot.reserved < allocation.quantity || lot.physical < amount)
          fail('La reserva requiere revisión.', 409);
        const before = lot.physical;
        lot.reserved -= allocation.quantity;
        lot.physical -= amount;
        remaining -= amount;
        allocation.withdrawn = amount;
        allocation.released = allocation.quantity - amount;
        if (amount)
          audit(d, user, 'SALIDA_FISICA_INVENTARIO', lot.id, {
            dispatchId: x.id,
            productId: lot.productId,
            before,
            after: lot.physical,
            quantity: amount,
          });
      }
      if (remaining !== 0) fail('La reserva no cubre la cantidad a retirar.', 409);
      line.released =
        line.quantity - quantities.find((l) => l.productId === line.productId).quantity;
    }
    x.lines = quantities
      .filter((l) => l.quantity > 0)
      .map(({ productId, quantity }) => ({ productId, quantity }));
    x.state = withdrawing ? 'EN_TRANSITO' : 'RETIRO_IMPOSIBLE';
    if (withdrawing) x.withdrawnAt = now();
    x.withdrawal = event(user, body, { lines: quantities, partial });
    x.routeAtWithdrawal = withdrawing ? structuredClone(suggestedRoute(d, x)) : null;
    x.routeVerificationAtWithdrawal = withdrawing
      ? structuredClone(x.routeVerification ?? null)
      : null;
    if (withdrawing) {
      const warehouse = d.warehouses.find((w) => w.id === x.warehouseId),
        position = warehouse?.geography?.position ?? warehouse?.position;
      if (position)
        x.originAtWithdrawal = {
          ...structuredClone(warehouse.geography ?? {}),
          name: warehouse.name,
          position: [...position],
          reference: warehouse.geography?.reference ?? warehouse.name,
          source: warehouse.geography?.source ?? 'REGISTRO_DEL_ALMACEN',
        };
    }
    x.lastLocation = d.warehouses.find((w) => w.id === x.warehouseId)?.name ?? x.warehouseId;
    assignment.state = withdrawing ? 'EN_ENTREGA' : 'LIBERADA';
    d.inventoryRevision++;
  } else if (type === 'DISPATCH_INCIDENT') {
    if (body.kind === 'RETIRO_IMPOSIBLE')
      fail(
        'Para cancelar el retiro y liberar la reserva, registra un retiro sin productos. Para una pausa usa interrupción temporal.',
        422,
      );
    if (!['AUTORIZADO', 'EN_TRANSITO', 'LLEGADA_REGISTRADA', 'INTERRUMPIDO'].includes(x.state))
      fail('El estado no admite incidencias.', 409);
    (x.incidents ??= []).push(event(user, body, { kind: body.kind }));
    x.resumeState = x.state === 'INTERRUMPIDO' ? x.resumeState : x.state;
    x.state = 'INTERRUMPIDO';
    x.lastLocation = body.location;
    if (body.kind === 'RUTA_BLOQUEADA')
      x.routeVerification = event(user, body, { available: false, source: body.reason });
    if (x.pendingHandoff) {
      audit(d, user, 'TRANSFERENCIA_CANCELADA_POR_INCIDENCIA', x.id, x.pendingHandoff);
      x.pendingHandoff = null;
    }
  } else if (type === 'RESUME_DISPATCH') {
    if (x.state !== 'INTERRUMPIDO') fail('El despacho no está interrumpido.', 409);
    recentRoute(d, x);
    x.state = x.resumeState ?? (x.withdrawnAt ? 'EN_TRANSITO' : 'AUTORIZADO');
    x.lastLocation = body.location;
  } else if (type === 'OFFER_HANDOFF') {
    if (!x.withdrawnAt || !custodyLines(d, x).some((l) => l.quantity > 0))
      fail('No hay carga bajo custodia para transferir.', 409);
    if (!eligibleBrigade(d, body.brigadeId) || body.brigadeId === x.brigadeId)
      fail('Selecciona otra brigada habilitada con personal autorizado.');
    if (x.pendingReturn) fail('Resuelve la devolución pendiente antes de transferir.', 409);
    x.pendingHandoff = event(user, body, {
      brigadeId: body.brigadeId,
      from: x.brigadeId,
      lines: custodyLines(d, x).filter((l) => l.quantity > 0),
    });
    x.lastLocation = body.location;
  } else if (type === 'ACCEPT_HANDOFF') {
    (x.handoffs ??= []).push({
      ...x.pendingHandoff,
      acceptedAt: now(),
      acceptedBy: user.id,
      acceptanceReason: body.reason,
      location: body.location,
    });
    x.brigadeId = user.entityId;
    x.pendingHandoff = null;
    x.lastLocation = body.location;
    x.routeVerification = null;
  } else if (type === 'ARRIVE') {
    if (x.state !== 'EN_TRANSITO' || !x.withdrawnAt)
      fail('Solo puedes registrar llegada después del retiro.', 409);
    x.state = 'LLEGADA_REGISTRADA';
    x.arrivedAt = now();
    x.lastLocation =
      body.location ?? x.destination?.name ?? d.communes.find((c) => c.id === x.communeId)?.name;
  } else if (type === 'REQUEST_RETURN') {
    if (!x.withdrawnAt || x.pendingReturn)
      fail('No hay retiro o ya existe devolución pendiente.', 409);
    checkQuantities(body.lines, custodyLines(d, x));
    if (!body.lines.some((l) => l.quantity > 0)) fail('Indica cantidades devueltas.');
    x.pendingReturn = event(user, body, { lines: body.lines.filter((l) => l.quantity > 0) });
    x.lastLocation = body.location;
  } else if (type === 'ACCEPT_RETURN') {
    if (!x.pendingReturn) fail('No hay devolución pendiente.', 409);
    checkQuantities(x.pendingReturn.lines, custodyLines(d, x));
    const returned = {
      ...x.pendingReturn,
      acceptedAt: now(),
      acceptedBy: user.id,
      acceptanceReason: body.reason,
    };
    for (const line of returned.lines) {
      const original = assignment.lines
        .find((l) => l.productId === line.productId)
        .allocations.map((a) => d.lots.find((l) => l.id === a.lotId));
      const lot = {
        id: id(),
        ngoId: x.ngoId,
        warehouseId: x.warehouseId,
        productId: line.productId,
        physical: line.quantity,
        reserved: 0,
        condition: 'CUARENTENA',
        expiry:
          original
            .map((l) => l.expiry)
            .filter(Boolean)
            .sort()[0] ?? null,
        batch: `Devolución ${x.code}`,
        createdAt: now(),
        returnDispatchId: x.id,
      };
      d.lots.push(lot);
      audit(d, user, 'DEVOLUCION_FISICA_INVENTARIO', lot.id, {
        dispatchId: x.id,
        quantity: line.quantity,
        productId: line.productId,
        before: 0,
        after: line.quantity,
        reason: body.reason,
      });
    }
    (x.returns ??= []).push(returned);
    x.pendingReturn = null;
    d.inventoryRevision++;
    if (
      !custodyLines(d, x).some((l) => l.quantity > 0) &&
      !d.receipts.some((r) => r.dispatchId === x.id && r.final === false)
    ) {
      x.state = d.receipts.some((r) => r.dispatchId === x.id) ? 'CONCILIADO' : 'DEVUELTO';
      assignment.state = x.state;
    }
  } else if (type === 'RESOLVE_LOSS') {
    if (!x.withdrawnAt || x.pendingReturn)
      fail('No puedes conciliar pérdidas en este estado.', 409);
    checkQuantities(body.lines, custodyLines(d, x));
    if (!body.lines.some((l) => l.quantity > 0)) fail('Indica la pérdida confirmada.');
    (x.losses ??= []).push(event(user, body, { lines: body.lines.filter((l) => l.quantity > 0) }));
    if (
      !custodyLines(d, x).some((l) => l.quantity > 0) &&
      !d.receipts.some((r) => r.dispatchId === x.id && r.final === false)
    ) {
      x.state = 'CONCILIADO';
      assignment.state = 'CONCILIADO';
    }
  } else if (type === 'RECEIVE') {
    receive(d, user, x, body);
  }
  refreshCustody(d, x);
  const auditType =
    type === 'WITHDRAW'
      ? x.withdrawal.partial
        ? 'RETIRO_PARCIAL_CONFIRMADO'
        : 'RETIRO_COMPLETO_CONFIRMADO'
      : type === 'ARRIVE'
        ? 'LLEGADA_REGISTRADA'
        : type;
  const eventLines =
    type === 'ACCEPT_RETURN'
      ? x.returns.at(-1).lines
      : type === 'OFFER_HANDOFF'
        ? x.pendingHandoff.lines
        : type === 'ACCEPT_HANDOFF'
          ? x.handoffs.at(-1).lines
          : (body.lines ?? x.lines);
  audit(d, user, auditType, x.id, {
    ...event(user, body),
    state: x.state,
    lines: eventLines,
    ...(type === 'VERIFY_ROUTE' ? { verification: structuredClone(x.routeVerification) } : {}),
  });
  const messages = {
    WITHDRAW: x.withdrawnAt ? 'Retiro registrado.' : 'Retiro imposible registrado.',
    ARRIVE: 'Llegada registrada. La comunidad debe confirmar la recepción.',
    RECEIVE: body.final === false ? 'Conteo parcial guardado.' : 'Recepción finalizada.',
    REASSIGN_DISPATCH: 'Brigada responsable actualizada.',
    VERIFY_ROUTE: 'Verificación de ruta registrada.',
    DISPATCH_INCIDENT: 'Incidencia registrada.',
    RESUME_DISPATCH: 'Traslado reanudado.',
    OFFER_HANDOFF: 'Transferencia pendiente de aceptación por la otra brigada.',
    ACCEPT_HANDOFF: 'Transferencia aceptada.',
    REQUEST_RETURN: 'Devolución pendiente de verificación por la ONG.',
    ACCEPT_RETURN: 'Devolución recibida en cuarentena.',
    RESOLVE_LOSS: 'Pérdida registrada.',
  };
  return { id: x.id, message: messages[type] };
}

function receive(d, user, x, body) {
  if (x.state !== 'LLEGADA_REGISTRADA' || x.pendingReturn)
    fail('La entrega aún no llegó o no está disponible para recepción.', 409);
  let receipt = d.receipts.find((r) => r.dispatchId === x.id);
  if (receipt && receipt.final !== false) fail('La recepción ya fue finalizada.', 409);
  if (receipt && receipt.version !== body.version)
    fail('La recepción cambió. Revisa la versión vigente.', 409);
  const final = body.final !== false;
  if (
    body.lines.length !== x.lines.length ||
    new Set(body.lines.map((l) => l.productId)).size !== x.lines.length
  )
    fail('Revisa todos los productos del manifiesto.');
  const fields = {};
  for (const [index, line] of body.lines.entries()) {
    const sent = x.lines.find((l) => l.productId === line.productId),
      previous = receipt?.lines.find((l) => l.productId === line.productId);
    const taken = previous
      ? previous.conforming + previous.damaged + previous.wrong + previous.missing
      : 0;
    const excluded =
      movementTotal(x, 'returns', line.productId) + movementTotal(x, 'losses', line.productId);
    const remaining = (sent?.quantity ?? 0) - excluded - taken;
    const counted = line.conforming + line.damaged + line.wrong + line.missing;
    if (
      !sent ||
      counted > remaining ||
      (final && counted !== remaining) ||
      (!final && line.missing)
    )
      fields[`lines.${index}.conforming`] =
        `Debes conciliar ${remaining} pendientes; una recepción parcial no declara faltantes definitivos.`;
    if (line.damaged + line.wrong + line.missing > 0 && !line.reason?.trim())
      fields[`lines.${index}.reason`] = 'Explica la discrepancia.';
  }
  if (Object.keys(fields).length) fail('Revisa la conciliación por producto.', 422, fields);
  if (!final && !body.lines.some((l) => l.conforming + l.damaged + l.wrong > 0))
    fail('La recepción parcial debe registrar alguna entrega física.');
  if (
    body.evidence &&
    !/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(
      body.evidence.data,
    )
  )
    fail('Formato de evidencia no permitido.', 422);
  if (!receipt) {
    receipt = {
      id: id(),
      dispatchId: x.id,
      requestId: x.requestId,
      communeId: user.entityId,
      lines: x.lines.map((l) => ({
        productId: l.productId,
        conforming: 0,
        damaged: 0,
        wrong: 0,
        missing: 0,
        reason: '',
      })),
      version: 0,
      events: [],
    };
    d.receipts.push(receipt);
  }
  for (const line of body.lines) {
    const total = receipt.lines.find((l) => l.productId === line.productId);
    for (const key of ['conforming', 'damaged', 'wrong', 'missing']) total[key] += line[key];
    if (line.reason) total.reason = [total.reason, line.reason.trim()].filter(Boolean).join('; ');
    const excluded =
      movementTotal(x, 'returns', line.productId) + movementTotal(x, 'losses', line.productId);
    if (final && excluded > 0) total.excludedBeforeReceipt = excluded;
  }
  receipt.events.push(event(user, body, { lines: structuredClone(body.lines), final }));
  Object.assign(receipt, {
    final,
    version: receipt.version + 1,
    confirmedAt: now(),
    confirmedBy: user.name,
    confirmedById: user.id,
    observation: body.observation ?? receipt.observation ?? '',
    evidence: body.evidence ?? receipt.evidence ?? null,
    state: !final
      ? 'PARCIAL'
      : receipt.lines.some((l) => l.damaged + l.wrong + l.missing > 0)
        ? 'CON_OBSERVACIONES'
        : 'CONFORME',
  });
  d.assignments.find((a) => a.id === x.assignmentId).state = !final
    ? 'EN_ENTREGA'
    : receipt.state === 'CONFORME'
      ? 'RECIBIDA'
      : 'CON_INCIDENCIA';
  audit(
    d,
    user,
    final
      ? receipt.state === 'CONFORME'
        ? 'RECEPCION_CONFORME'
        : 'RECEPCION_CON_OBSERVACIONES'
      : 'RECEPCION_PARCIAL',
    receipt.id,
    { dispatchId: x.id, lines: body.lines, version: receipt.version },
  );
}
