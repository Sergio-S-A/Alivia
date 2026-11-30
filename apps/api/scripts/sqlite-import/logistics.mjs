import { createHash } from 'node:crypto';
import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';
import { assignmentReservesStock } from '@alivia/contracts/assignment-state.mjs';
import {
  balance,
  custodyLines,
  effectiveCommitment,
  movementTotal,
} from '../../src/domain-core.mjs';
import { deliveryPlace } from '../../src/delivery-place.mjs';
import { AUDIT_PUBLIC_MAP } from '../../src/public-ledger.mjs';
import { matchesFile } from '../../src/infra/storage.ts';
import { archiveData, by, byId, invalid, mappedId } from './source.mjs';
import { date } from './directory.mjs';

const requestId = (id) => mappedId('requests', id);
const assignmentId = (id) => mappedId('assignments', id);
const dispatchId = (id) => mappedId('dispatches', id);
const receiptId = (id) => mappedId('receipts', id);

function addRequests(state, context, directory, sink) {
  const codes = new Set();
  const emergencies = byId(state.emergencies);
  for (const row of state.requests) {
    const scope = {
      assignments: context.assignmentsByRequest.get(row.id) ?? [],
      dispatches: context.dispatchesByRequest.get(row.id) ?? [],
      receipts: context.receiptsByRequest.get(row.id) ?? [],
    };
    const id = requestId(row.id);
    const destination = deliveryPlace(state, row);
    const code = publicTrackingCode('request', row.id);
    if (codes.has(code))
      invalid('requests', row.id, 'El código público coincide con el de otra solicitud.');
    codes.add(code);
    const eventState = row.emergencyId ? emergencies.get(row.emergencyId)?.state : null;
    const actor =
      row.submittedBy?.id ??
      context.activity.get(row.id)?.find((entry) => entry.type === 'SOLICITUD_PRESENTADA')?.userId;
    sink.add('logistics.requests', {
      id,
      public_code: code,
      community_id: directory.organizationsKey(row.communeId),
      created_by: directory.usersRef(actor, 'requests', row.id),
      center_id: destination.centerId ? directory.placesKey(destination.centerId) : null,
      destination_name: destination.name,
      destination_latitude: destination.position[0],
      destination_longitude: destination.position[1],
      destination_reference: destination.reference,
      population: row.population ?? null,
      situation: row.situation,
      justification: row.justification ?? '',
      duplicate_reason: row.duplicateReason ?? null,
      version: row.version ?? 1,
      created_at: date(row.createdAt, 'requests', row.id),
      legacy_case_state: ['CONCILIACION', 'FINALIZADA'].includes(eventState) ? eventState : null,
    });
    sink.archive('requestHistory', row.id, {
      legacyCode: row.code,
      emergencyId: row.emergencyId ?? null,
      priority: row.priority,
      prioritySimulated: row.prioritySimulated,
      submittedBy: row.submittedBy,
      destination,
      possibleDuplicates: row.possibleDuplicates,
    });
    const lines = new Map(row.lines.map((line) => [line.productId, line.quantity]));
    for (const assignment of scope.assignments)
      for (const line of assignment.lines)
        if (!lines.has(line.productId)) lines.set(line.productId, 0);
    for (const [product_id, quantity] of lines)
      sink.add('logistics.request_lines', { request_id: id, product_id, quantity });
    for (const line of balance(scope, row))
      sink.balances.push({
        request_id: id,
        product_id: line.productId,
        requested: line.requested,
        committed: line.approved,
        withdrawn: line.withdrawn,
        received: line.received,
        pending: line.unassigned,
      });
    for (const revision of row.revisions ?? []) {
      sink.add('logistics.request_revisions', {
        request_id: id,
        version: revision.version,
        population: revision.population ?? null,
        situation: revision.situation,
        justification: revision.justification ?? '',
        reason: revision.reason,
        changed_by: directory.usersRef(revision.userId, 'requests', row.id),
        changed_at: date(revision.at, 'requests', row.id),
      });
      for (const line of revision.lines)
        sink.add('logistics.request_revision_lines', {
          request_id: id,
          version: revision.version,
          product_id: line.productId,
          quantity: line.quantity,
        });
    }
  }
}

function addInventory(state, directory, add) {
  for (const { id, name, unit, category, expires } of state.products)
    add('logistics.products', { id, name, unit, category, expires: Boolean(expires) });
  for (const row of state.lots) {
    add('logistics.lots', {
      id: mappedId('lots', row.id),
      ngo_id: directory.organizationsKey(row.ngoId),
      warehouse_id: directory.placesKey(row.warehouseId),
      product_id: row.productId,
      batch: row.batch ?? 'Sin lote',
      expiry: row.expiry ?? null,
      condition: row.condition ?? 'APTO',
      physical: row.physical,
      reserved: row.reserved,
      version: row.version ?? 1,
      created_at: date(row.createdAt, 'lots', row.id),
    });
  }
  for (const [key, max_quantity] of Object.entries(state.caps)) {
    const [ngoId, product_id] = key.split(':');
    add('logistics.caps', { ngo_id: directory.organizationsKey(ngoId), product_id, max_quantity });
  }
}

function assignmentState(row, dispatch) {
  switch (row.state) {
    case 'RESERVADA':
      return row.preparedAt ? 'PREPARADA' : 'RESERVADA';
    case 'SALIDA_AUTORIZADA':
      return dispatch?.acceptedAt ? 'ASUMIDA' : row.preparedAt ? 'PREPARADA' : 'RESERVADA';
    case 'DEVUELTO':
    case 'CONCILIADO':
      return 'CON_INCIDENCIA';
    default:
      return row.state;
  }
}

function addAssignments(state, context, directory, sink) {
  const replacementReservations = new Map();
  for (const row of state.assignments) {
    const id = assignmentId(row.id);
    const dispatch = context.dispatchForAssignment.get(row.id);
    const receipt = dispatch ? context.receiptForDispatch.get(dispatch.id) : null;
    const scope = { dispatches: dispatch ? [dispatch] : [], receipts: receipt ? [receipt] : [] };
    const origin = dispatch?.originAtWithdrawal ?? directory.places.get(row.warehouseId);
    if (!origin) invalid('assignments', row.id, 'Falta el almacén de origen.');
    const actor =
      row.createdBy ??
      [row.id, row.proposalId]
        .flatMap((key) => context.activity.get(key) ?? [])
        .find((entry) =>
          ['APORTE_ELEGIDO_Y_RESERVADO', 'PROPUESTA_APROBADA_Y_RESERVADA'].includes(entry.type),
        )?.userId;
    sink.add('logistics.assignments', {
      id,
      request_id: requestId(row.requestId),
      ngo_id: directory.organizationsKey(row.ngoId),
      warehouse_id: directory.placesKey(row.warehouseId),
      origin_name: origin.name,
      origin_latitude: origin.position[0],
      origin_longitude: origin.position[1],
      origin_reference: origin.reference ?? origin.geography?.reference,
      created_by: directory.usersRef(actor, 'assignments', row.id),
      prepared_by: row.preparedBy
        ? directory.usersRef(row.preparedBy, 'assignments', row.id)
        : null,
      prepared_at: row.preparedAt ? date(row.preparedAt, 'assignments', row.id) : null,
      version: Math.max(1, row.preparationVersion ?? 0),
      state: assignmentState(row, dispatch),
      created_at: date(row.createdAt, 'assignments', row.id),
    });
    sink.archive('assignmentHistory', row.id, {
      code: row.code,
      proposalId: row.proposalId,
      state: row.state,
      resolutions: row.resolutions,
    });
    for (const line of row.lines) {
      const commitment = effectiveCommitment(scope, row, line.productId);
      const receiptLine = receipt?.lines.find((item) => item.productId === line.productId);
      const replacement = receiptLine?.replacement;
      const replacementQuantity = replacement
        ? replacement.damaged + replacement.wrong + replacement.missing
        : 0;
      const keys = {
        assignment_id: id,
        request_id: requestId(row.requestId),
        warehouse_id: directory.placesKey(row.warehouseId),
        product_id: line.productId,
      };
      sink.add('logistics.assignment_lines', {
        ...keys,
        quantity: line.quantity,
        released: line.quantity - commitment - replacementQuantity,
      });
      const sent = dispatch?.withdrawnAt
        ? (dispatch.lines.find((item) => item.productId === line.productId)?.quantity ?? 0)
        : 0;
      let accounted = 0;
      for (const allocation of line.allocations) {
        const released = allocation.released ?? 0;
        const withdrawn =
          allocation.withdrawn ?? (dispatch?.withdrawnAt ? allocation.quantity - released : 0);
        accounted += withdrawn;
        sink.add('logistics.allocations', {
          assignment_id: keys.assignment_id,
          warehouse_id: keys.warehouse_id,
          product_id: keys.product_id,
          lot_id: mappedId('lots', allocation.lotId),
          quantity: allocation.quantity,
          withdrawn,
          released: assignmentReservesStock(row) ? released : allocation.quantity - withdrawn,
        });
      }
      if (accounted !== sent)
        invalid('assignments', row.id, 'El retiro por lote difiere de la cantidad del traslado.');
      for (const link of line.replacementLinks ?? []) {
        const retained = Math.min(link.quantity, commitment);
        sink.add('logistics.replacement_allocations', {
          assignment_id: id,
          receipt_id: receiptId(link.receiptId),
          product_id: line.productId,
          quantity: link.quantity,
          released: link.quantity - retained,
        });
        const key = JSON.stringify([link.receiptId, line.productId]);
        replacementReservations.set(key, (replacementReservations.get(key) ?? 0) + retained);
      }
    }
  }
  return replacementReservations;
}

function addDispatches(state, context, directory, sink) {
  const codes = new Set();
  for (const row of state.dispatches) {
    const id = dispatchId(row.id);
    const code = publicTrackingCode('dispatch', row.id);
    if (codes.has(code))
      invalid('dispatches', row.id, 'El código público coincide con el de otro traslado.');
    codes.add(code);
    const verification = row.routeVerification;
    const asUser = (value) => directory.usersRef(value, 'dispatches', row.id);
    sink.add('logistics.dispatches', {
      id,
      legacy_public_code: code,
      assignment_id: assignmentId(row.assignmentId),
      brigade_id: directory.organizationsKey(row.brigadeId),
      accepted_by: row.acceptedBy ? asUser(row.acceptedBy) : null,
      state: row.state,
      verified_at: verification ? date(verification.at, 'dispatches', row.id) : null,
      verified_available: verification?.available ?? null,
      verified_source: verification?.source ?? null,
      verified_location: verification?.location ?? null,
      withdrawn_at: row.withdrawnAt ? date(row.withdrawnAt, 'dispatches', row.id) : null,
      arrived_at: row.arrivedAt ? date(row.arrivedAt, 'dispatches', row.id) : null,
      created_at: date(row.createdAt, 'dispatches', row.id),
      version: row.version ?? 1,
    });
    sink.archive('dispatchHistory', row.id, {
      code: row.code,
      destination: row.destination,
      originAtWithdrawal: row.originAtWithdrawal,
      routeAtWithdrawal: row.routeAtWithdrawal,
      routeVerificationAtWithdrawal: row.routeVerificationAtWithdrawal,
      custody: row.custody,
      lastLocation: row.lastLocation,
      acceptedAt: row.acceptedAt,
      withdrawal: row.withdrawal,
      incidents: row.incidents,
      handoffs: row.handoffs,
      returns: row.returns,
      losses: row.losses,
    });
    const receipt = context.receiptForDispatch.get(row.id);
    for (const line of row.lines) {
      const product_id = line.productId;
      sink.add('logistics.dispatch_lines', {
        dispatch_id: id,
        assignment_id: assignmentId(row.assignmentId),
        product_id,
        sent: row.withdrawnAt ? line.quantity : 0,
        returned: movementTotal(row, 'returns', product_id),
        lost: movementTotal(row, 'losses', product_id),
      });
    }
    for (const line of custodyLines({ receipts: receipt ? [receipt] : [] }, row))
      sink.custody.push({ dispatch_id: id, product_id: line.productId, quantity: line.quantity });
    for (const handoff of [
      ...(row.handoffs ?? []),
      ...(row.pendingHandoff ? [row.pendingHandoff] : []),
    ]) {
      sink.add('logistics.handoffs', {
        id: mappedId('handoffs', handoff.id),
        dispatch_id: id,
        from_brigade: directory.organizationsKey(handoff.from),
        to_brigade: directory.organizationsKey(handoff.brigadeId),
        reason: handoff.reason,
        location: handoff.location,
        accepted_by: handoff.acceptedBy ? asUser(handoff.acceptedBy) : null,
        created_at: date(handoff.at, 'dispatches', row.id),
      });
    }
    for (const returned of [
      ...(row.returns ?? []),
      ...(row.pendingReturn ? [row.pendingReturn] : []),
    ]) {
      const return_id = mappedId('returns', returned.id);
      sink.add('logistics.returns', {
        id: return_id,
        dispatch_id: id,
        reason: returned.reason,
        location: returned.location,
        requested_by: asUser(returned.userId),
        accepted_by: returned.acceptedBy ? asUser(returned.acceptedBy) : null,
        created_at: date(returned.at, 'dispatches', row.id),
      });
      for (const line of returned.lines)
        sink.add('logistics.return_lines', {
          return_id,
          dispatch_id: id,
          product_id: line.productId,
          quantity: line.quantity,
        });
    }
  }
}

function addEvidence(row, receipt, sink) {
  const match =
    typeof row.evidence.data === 'string' &&
    /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      row.evidence.data,
    );
  if (
    !match ||
    match[2].length > 2_000_000 ||
    typeof row.evidence.name !== 'string' ||
    !row.evidence.name.trim()
  )
    invalid('receipts', row.id, 'La evidencia no tiene tipo, tamaño o nombre compatible.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== match[2].replace(/=+$/, ''))
    invalid('receipts', row.id, 'La evidencia Base64 no es válida.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const id = mappedId('evidence', 'receipt:' + row.id);
  const file = {
    id,
    sha256,
    dispatch_id: receipt.dispatch_id,
    receipt_id: receipt.id,
    uploaded_by: receipt.confirmed_by,
    file_name: row.evidence.name,
    mime_type: match[1],
    size_bytes: bytes.length,
    storage_key: 'imported/sqlite/' + receipt.id + '/' + sha256,
    created_at: receipt.confirmed_at,
    expires_at: receipt.confirmed_at,
  };
  if (bytes.length > 1_500_000 || !matchesFile(file, bytes))
    invalid('receipts', row.id, 'La evidencia no supera la validación de formato o tamaño.');
  sink.add('logistics.evidence_files', file);
  sink.evidence.push({ ...file, bytes });
}

function addReceipts(state, replacementReservations, directory, sink) {
  for (const row of state.receipts) {
    const actor = row.confirmedById ?? row.events?.at(-1)?.userId;
    const receipt = {
      id: receiptId(row.id),
      dispatch_id: dispatchId(row.dispatchId),
      confirmed_by: directory.usersRef(actor, 'receipts', row.id),
      confirmed_at: date(row.confirmedAt, 'receipts', row.id),
      final: row.final !== false,
      observation: row.observation ?? '',
      version: row.version ?? 1,
    };
    sink.add('logistics.receipts', receipt);
    sink.archive('receiptHistory', row.id, {
      state: row.state,
      events: row.events,
      replacementEvents: row.replacementEvents,
    });
    for (const line of row.lines) {
      sink.add('logistics.receipt_lines', {
        receipt_id: receipt.id,
        dispatch_id: receipt.dispatch_id,
        product_id: line.productId,
        conforming: line.conforming,
        damaged: line.damaged,
        wrong: line.wrong,
        missing: line.missing,
        excluded_before: line.excludedBeforeReceipt ?? 0,
        reason: line.reason ?? '',
      });
      if (!line.replacement) continue;
      const { damaged, wrong, missing } = line.replacement;
      const replacement = row.replacementEvents?.at(-1);
      if (damaged + wrong + missing > 0)
        sink.add('logistics.replacements', {
          receipt_id: receipt.id,
          product_id: line.productId,
          quantity: damaged + wrong + missing,
          reserved: replacementReservations.get(JSON.stringify([row.id, line.productId])) ?? 0,
          reason: replacement?.reason ?? line.reason ?? '',
          created_by: directory.usersRef(replacement?.userId ?? actor, 'receipts', row.id),
          created_at: replacement ? date(replacement.at, 'receipts', row.id) : receipt.confirmed_at,
        });
    }
    if (row.evidence) addEvidence(row, receipt, sink);
  }
}

function addAudit(state, directory, add) {
  const requests = byId(state.requests);
  const assignments = byId(state.assignments);
  const dispatches = byId(state.dispatches);
  const receipts = byId(state.receipts);
  for (const event of state.audit) {
    const objectId = event.objectId;
    const detail = event.detail ?? {};
    const dispatch = dispatches.get(objectId) ?? dispatches.get(detail.dispatchId);
    const legacyRequest =
      requests.get(objectId)?.id ??
      assignments.get(objectId)?.requestId ??
      dispatch?.requestId ??
      receipts.get(objectId)?.requestId ??
      detail.requestId;
    const request_id = requests.has(legacyRequest) ? requestId(legacyRequest) : null;
    const category = AUDIT_PUBLIC_MAP[event.type]?.category;
    const entity_id = dispatches.has(objectId)
      ? dispatchId(objectId)
      : assignments.has(objectId)
        ? assignmentId(objectId)
        : receipts.has(objectId)
          ? receiptId(objectId)
          : requests.has(objectId)
            ? requestId(objectId)
            : directory.organizations.has(objectId)
              ? directory.organizationsKey(objectId)
              : directory.migratedUsers.has(objectId)
                ? directory.usersKey(objectId)
                : mappedId('audit-object', objectId ?? event.id);
    add('audit.events', {
      legacy_id: mappedId('audit', event.id),
      occurred_at: date(event.at, 'audit', event.id),
      actor_id: directory.migratedUsers.has(event.userId) ? directory.usersKey(event.userId) : null,
      actor_role: event.role,
      organization_id: directory.organizations.has(event.entityId)
        ? directory.organizationsKey(event.entityId)
        : null,
      event_type: event.type,
      entity_id,
      request_id,
      public_category: request_id && category && category !== 'ingresos' ? category : null,
      data: archiveData({ legacyObjectId: objectId, detail }),
    });
  }
}

export function addLogistics(snapshot, directory, sink) {
  const { state } = snapshot;
  const context = {
    activity: by(state.audit, 'objectId'),
    assignmentsByRequest: by(state.assignments, 'requestId'),
    dispatchesByRequest: by(state.dispatches, 'requestId'),
    receiptsByRequest: by(state.receipts, 'requestId'),
    dispatchForAssignment: new Map(state.dispatches.map((row) => [row.assignmentId, row])),
    receiptForDispatch: new Map(state.receipts.map((row) => [row.dispatchId, row])),
  };
  addRequests(state, context, directory, sink);
  addInventory(state, directory, sink.add);
  const replacementReservations = addAssignments(state, context, directory, sink);
  addDispatches(state, context, directory, sink);
  addReceipts(state, replacementReservations, directory, sink);
  addAudit(state, directory, sink.add);
}
