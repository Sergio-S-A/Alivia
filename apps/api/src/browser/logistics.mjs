import { rows, iso } from './directory.mjs';

export function emptyLogisticsScope() {
  return {
    requests: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    lots: [],
    caps: {},
    proposals: [],
    audit: [],
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEPT_CODE_RE = /^(?:0[1-9]|1[0-9]|2[0-5])$/;

const OPEN_REQUEST_EXISTS_SQL = `EXISTS (
  SELECT 1 FROM logistics.request_lines rl
  WHERE rl.request_id=r.id AND rl.quantity>0
    AND rl.quantity > greatest(
      coalesce((SELECT sum(al.quantity - al.released) FROM logistics.assignment_lines al
        WHERE al.request_id=rl.request_id AND al.product_id=rl.product_id), 0)
      - coalesce((SELECT sum(rep.quantity) FROM logistics.replacements rep
        JOIN logistics.receipts rx ON rx.id=rep.receipt_id
        JOIN logistics.dispatches dx ON dx.id=rx.dispatch_id
        JOIN logistics.assignments ax ON ax.id=dx.assignment_id
        WHERE ax.request_id=rl.request_id AND rep.product_id=rl.product_id), 0),
      0
    )
)`;

export async function logisticsScope(db, actor, options = {}) {
  const role = actor?.role ?? 'PUBLIC';
  const org = actor?.organizationId ?? null;
  if (role === 'ADMIN' || role === 'PENDING') return emptyLogisticsScope();

  const screenUrl = options.screenUrl;
  const pathname = screenUrl?.pathname ?? '';
  const searchParams = screenUrl?.searchParams;
  const requestedDept = searchParams?.get('department') ?? '';
  const validDept = DEPT_CODE_RE.test(requestedDept) ? requestedDept : '';

  if (
    (role === 'ONG' && /^\/ong\/(?:almacenes|equipo|perfil|organizacion)$/.test(pathname)) ||
    (role === 'BRI' && /^\/brigada\/(?:equipo|perfil|organizacion)$/.test(pathname))
  ) {
    return emptyLogisticsScope();
  }

  const isInventoryScreen = role === 'ONG' && pathname.includes('/inventario');
  const inventoryProductId = pathname.match(/\/inventario\/productos\/([^/]+)$/)?.[1] ?? null;

  if (isInventoryScreen) {
    const [lots, caps, ledger] = await Promise.all([
      rows(db, 'SELECT l.* FROM logistics.lots l WHERE l.ngo_id=$1 ORDER BY l.created_at,l.id', [
        org,
      ]),
      rows(db, 'SELECT ngo_id,product_id,max_quantity FROM logistics.caps WHERE ngo_id=$1', [org]),
      inventoryProductId
        ? rows(
            db,
            `SELECT e.seq::text,e.occurred_at,e.actor_role,e.actor_id,e.organization_id,e.event_type,e.entity_id,
              e.request_id,e.data,u.name AS actor_name
            FROM audit.events e LEFT JOIN identity.users u ON u.id=e.actor_id
            WHERE e.entity_id IN (SELECT id FROM logistics.lots WHERE ngo_id=$1 AND product_id=$2)
            ORDER BY e.seq`,
            [org, inventoryProductId],
          )
        : Promise.resolve([]),
    ]);
    return {
      ...emptyLogisticsScope(),
      lots: lots.map((row) => ({
        id: row.id,
        ngoId: row.ngo_id,
        warehouseId: row.warehouse_id,
        productId: row.product_id,
        batch: row.batch,
        expiry: iso(row.expiry)?.slice(0, 10) ?? null,
        condition: row.condition,
        physical: row.physical,
        reserved: row.reserved,
        version: row.version,
        createdAt: iso(row.created_at),
      })),
      caps: Object.fromEntries(
        caps.map((row) => [row.ngo_id + ':' + row.product_id, row.max_quantity]),
      ),
      audit: ledger.map((record) => browserEvent(record, role)),
    };
  }

  const isOngNeedsList = role === 'ONG' && pathname.endsWith('/solicitudes');
  const isOngMap =
    role === 'ONG' && pathname.endsWith('/dashboard') && Boolean(searchParams?.has('map'));
  const isBriPickupsList = role === 'BRI' && pathname.endsWith('/disponibles');

  let regionCounts;
  let departmentSqlFilter = null;
  if ((isOngNeedsList || isOngMap || isBriPickupsList) && org) {
    const [ownOrg] = await rows(
      db,
      'SELECT left(district_code, 2) AS dept FROM org.organizations WHERE id=$1',
      [org],
    );
    const ownDept = ownOrg?.dept ?? '';
    const activeDept = requestedDept === 'all' ? 'all' : validDept || ownDept || 'all';
    if (activeDept !== 'all') departmentSqlFilter = activeDept;

    if (isOngNeedsList || isOngMap) {
      const [counts] = await rows(
        db,
        `SELECT
          count(*)::int AS national_count,
          count(*) FILTER (WHERE $1::text <> '' AND left(c.district_code, 2) = $1)::int AS local_count
        FROM logistics.requests r
        JOIN org.organizations c ON c.id = r.community_id
        WHERE ${OPEN_REQUEST_EXISTS_SQL}`,
        [ownDept],
      );
      regionCounts = {
        localCount: counts?.local_count ?? 0,
        nationalCount: counts?.national_count ?? 0,
      };
    } else if (isBriPickupsList) {
      const [counts] = await rows(
        db,
        `SELECT
          count(*)::int AS national_count,
          count(*) FILTER (
            WHERE $1::text <> '' AND (left(com.district_code, 2) = $1 OR left(ngo.district_code, 2) = $1)
          )::int AS local_count
        FROM logistics.assignments a
        JOIN logistics.requests r ON r.id = a.request_id
        JOIN org.organizations com ON com.id = r.community_id
        JOIN org.organizations ngo ON ngo.id = a.ngo_id
        WHERE a.state = 'PREPARADA'`,
        [ownDept],
      );
      regionCounts = {
        localCount: counts?.local_count ?? 0,
        nationalCount: counts?.national_count ?? 0,
      };
    }
  }

  const detailMatch =
    (role === 'ONG' || role === 'BRI') &&
    pathname.match(/^\/(?:ong|brigada)\/(solicitudes|asignaciones|despachos)\/([^/]+)$/);
  const detailKind = detailMatch && UUID_RE.test(detailMatch[2]) ? detailMatch[1] : null;
  const detailId = detailKind ? detailMatch[2] : null;

  let requests;
  if (detailKind && detailId) {
    const detailClause =
      detailKind === 'solicitudes'
        ? 'r.id = $3::uuid'
        : detailKind === 'asignaciones'
          ? 'r.id IN (SELECT request_id FROM logistics.assignments WHERE id = $3::uuid)'
          : 'r.id IN (SELECT a.request_id FROM logistics.dispatches d JOIN logistics.assignments a ON a.id = d.assignment_id WHERE d.id = $3::uuid)';
    requests = await rows(
      db,
      `SELECT r.id,r.public_code,r.community_id,r.center_id,r.destination_name,
      r.destination_latitude,r.destination_longitude,r.destination_reference,r.population,r.situation,
      r.justification,r.version,r.created_at,u.id AS author_id,u.name AS author_name
      FROM logistics.requests r JOIN identity.users u ON u.id=r.created_by
      WHERE ${detailClause} AND (
        $1='ONG' AND (${OPEN_REQUEST_EXISTS_SQL} OR EXISTS (SELECT FROM logistics.assignments a WHERE a.request_id=r.id AND a.ngo_id=$2))
        OR $1='BRI' AND EXISTS (SELECT FROM logistics.assignments a
          LEFT JOIN logistics.dispatches d ON d.assignment_id=a.id WHERE a.request_id=r.id AND
          (a.state='PREPARADA' OR d.brigade_id=$2 OR EXISTS (SELECT FROM logistics.handoffs h
            WHERE h.dispatch_id=d.id AND h.to_brigade=$2 AND h.accepted_by IS NULL)))
      )
      ORDER BY r.created_at,r.id`,
      [role, org, detailId],
    );
  } else {
    requests = await rows(
      db,
      `SELECT r.id,r.public_code,r.community_id,r.center_id,r.destination_name,
      r.destination_latitude,r.destination_longitude,r.destination_reference,r.population,r.situation,
      r.justification,r.version,r.created_at,u.id AS author_id,u.name AS author_name
      FROM logistics.requests r
      JOIN identity.users u ON u.id=r.created_by
      JOIN org.organizations com ON com.id=r.community_id
      WHERE $1='PUBLIC'
        OR ($1='COM' AND r.community_id=$2)
        OR ($1='ONG' AND (
          (${OPEN_REQUEST_EXISTS_SQL} AND ($3::text IS NULL OR left(com.district_code, 2) = $3))
          OR EXISTS (SELECT FROM logistics.assignments a WHERE a.request_id=r.id AND a.ngo_id=$2)
        ))
        OR ($1='BRI' AND EXISTS (
          SELECT FROM logistics.assignments a
          JOIN org.organizations ngo ON ngo.id=a.ngo_id
          LEFT JOIN logistics.dispatches d ON d.assignment_id=a.id
          WHERE a.request_id=r.id AND (
            (a.state='PREPARADA' AND ($3::text IS NULL OR left(com.district_code, 2) = $3 OR left(ngo.district_code, 2) = $3))
            OR d.brigade_id=$2
            OR EXISTS (SELECT FROM logistics.handoffs h
              WHERE h.dispatch_id=d.id AND h.to_brigade=$2 AND h.accepted_by IS NULL)
          )
        ))
      ORDER BY r.created_at,r.id`,
      [role, org, departmentSqlFilter],
    );
  }
  const ids = requests.map((row) => row.id);
  const hasRequests = ids.length > 0;
  const params = [ids, org, role];
  const needs = hasRequests
    ? await rows(
        db,
        'SELECT request_id,product_id,quantity FROM logistics.request_lines WHERE request_id=ANY($1::uuid[]) AND quantity>0 ORDER BY product_id',
        [ids],
      )
    : [];
  const corrections =
    !hasRequests || role === 'PUBLIC' || role === 'BRI'
      ? []
      : await rows(
          db,
          `SELECT request_id,version,reason FROM logistics.request_revisions WHERE request_id=ANY($1::uuid[]) ORDER BY version`,
          [ids],
        );
  const allocations = hasRequests
    ? await rows(
        db,
        `SELECT assignment_id,product_id,lot_id,quantity,withdrawn,released FROM logistics.allocations
        WHERE assignment_id IN (SELECT id FROM logistics.assignments WHERE request_id=ANY($1::uuid[]))`,
        [ids],
      )
    : [];
  const assignments = hasRequests
    ? await rows(
        db,
        `SELECT a.*,d.id AS dispatch_id,COALESCE((SELECT jsonb_agg(
        jsonb_build_object('productId',l.product_id,'quantity',l.quantity,'released',l.released,
          'directQuantity',l.direct_quantity,
          'effectiveQuantity',greatest(l.quantity-l.released-coalesce(p.quantity,0),0)) ORDER BY l.product_id)
        FROM logistics.assignment_lines l LEFT JOIN logistics.receipts x ON x.dispatch_id=d.id
        LEFT JOIN logistics.replacements p ON p.receipt_id=x.id AND p.product_id=l.product_id
        WHERE l.assignment_id=a.id),'[]') AS lines
        FROM logistics.assignments a LEFT JOIN logistics.dispatches d ON d.assignment_id=a.id
        WHERE a.request_id=ANY($1::uuid[]) ORDER BY a.created_at,a.id`,
        [ids],
      )
    : [];
  const shipments = hasRequests
    ? await rows(
        db,
        `SELECT d.*,a.request_id,a.ngo_id,a.warehouse_id,a.origin_name,
        a.origin_latitude,a.origin_longitude,a.origin_reference,
        coalesce((SELECT jsonb_agg(jsonb_build_object('productId',l.product_id,'sent',l.sent,
          'returned',l.returned,'lost',l.lost) ORDER BY l.product_id)
          FROM logistics.dispatch_lines l WHERE l.dispatch_id=d.id),'[]') AS lines
        FROM logistics.dispatches d JOIN logistics.assignments a ON a.id=d.assignment_id
        WHERE a.request_id=ANY($1::uuid[]) ORDER BY d.created_at,d.id`,
        [ids],
      )
    : [];
  const receipts = hasRequests
    ? await rows(
        db,
        `SELECT x.*,a.request_id,u.name AS person,
        CASE WHEN $2 IN ('COM','ONG','BRI') THEN (SELECT file_name FROM logistics.evidence_files WHERE receipt_id=x.id ORDER BY created_at,id LIMIT 1) END AS evidence_name,
        EXISTS (SELECT FROM logistics.evidence_files WHERE receipt_id=x.id) AS has_evidence
        FROM logistics.receipts x JOIN logistics.dispatches d ON d.id=x.dispatch_id
        JOIN logistics.assignments a ON a.id=d.assignment_id JOIN identity.users u ON u.id=x.confirmed_by
        WHERE a.request_id=ANY($1::uuid[]) ORDER BY x.confirmed_at,x.id`,
        [ids, role],
      )
    : [];
  const receiptsLines = hasRequests
    ? await rows(
        db,
        `SELECT l.*,p.quantity AS replacement_quantity FROM logistics.receipt_lines l
        JOIN logistics.dispatches d ON d.id=l.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id
        LEFT JOIN logistics.replacements p ON p.receipt_id=l.receipt_id AND p.product_id=l.product_id
        WHERE a.request_id=ANY($1::uuid[]) ORDER BY l.product_id`,
        [ids],
      )
    : [];
  const lots =
    role === 'ONG' || (role === 'BRI' && hasRequests)
      ? await rows(
          db,
          `SELECT l.* FROM logistics.lots l
        WHERE l.ngo_id=$2 AND $3='ONG' OR $3='BRI' AND EXISTS (
          SELECT FROM logistics.allocations p JOIN logistics.assignments a ON a.id=p.assignment_id
          WHERE p.lot_id=l.id AND a.state='PREPARADA' AND a.request_id=ANY($1::uuid[]))
        ORDER BY l.created_at,l.id`,
          params,
        )
      : [];
  const caps =
    role === 'ONG'
      ? await rows(
          db,
          'SELECT ngo_id,product_id,max_quantity FROM logistics.caps WHERE ngo_id=$1',
          [org],
        )
      : [];
  const dispatchIds = shipments.map((row) => row.id);
  const ledger =
    dispatchIds.length > 0
      ? await rows(
          db,
          `SELECT e.seq::text,e.occurred_at,e.actor_role,e.actor_id,e.organization_id,e.event_type,e.entity_id,
          e.request_id,e.data,u.name AS actor_name
        FROM audit.events e LEFT JOIN identity.users u ON u.id=e.actor_id
        WHERE e.entity_id = ANY($1::uuid[])
          AND e.event_type IN ('RETIRO_REGISTRADO', 'INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')
        ORDER BY e.seq`,
          [dispatchIds],
        )
      : [];
  const handoffs =
    !hasRequests || role === 'PUBLIC'
      ? []
      : await rows(
          db,
          `SELECT h.* FROM logistics.handoffs h
        JOIN logistics.dispatches d ON d.id=h.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id
        WHERE a.request_id=ANY($1::uuid[]) AND h.accepted_by IS NULL`,
          [ids],
        );
  const returns =
    !hasRequests || role === 'PUBLIC'
      ? []
      : await rows(
          db,
          `SELECT x.id,x.dispatch_id,x.reason,x.location,
        coalesce(jsonb_agg(jsonb_build_object('productId',l.product_id,'quantity',l.quantity)
          ORDER BY l.product_id) FILTER (WHERE l.product_id IS NOT NULL),'[]') AS lines
        FROM logistics.returns x JOIN logistics.dispatches d ON x.dispatch_id=d.id
        JOIN logistics.assignments a ON a.id=d.assignment_id LEFT JOIN logistics.return_lines l ON l.return_id=x.id
        WHERE a.request_id=ANY($1::uuid[]) AND x.accepted_by IS NULL GROUP BY x.id`,
          [ids],
        );
  const requestById = new Map(requests.map((request) => [request.id, request]));
  const needsByRequest = Map.groupBy(needs, (row) => row.request_id);
  const correctionsByRequest = Map.groupBy(corrections, (row) => row.request_id);
  const allocationsByAssignment = Map.groupBy(allocations, (row) => row.assignment_id);
  const receiptLinesByReceipt = Map.groupBy(receiptsLines, (row) => row.receipt_id);
  const assignmentById = new Map(assignments.map((row) => [row.id, row]));
  const events = ledger.map((record) => browserEvent(record, role));
  const eventsByObject = Map.groupBy(events, (event) => event.objectId);
  const pendingHandoff = new Map(handoffs.map((row) => [row.dispatch_id, row]));
  const pendingReturn = new Map(returns.map((row) => [row.dispatch_id, row]));
  return {
    requests: requests.map((row) => ({
      id: row.id,
      code: row.public_code,
      publicCode: row.public_code,
      communeId: row.community_id,
      emergencyId: null,
      historicalState: null,
      destination: role === 'PUBLIC' ? undefined : destination(row),
      submittedBy: role === 'COM' ? { id: row.author_id, name: row.author_name } : undefined,
      version: row.version,
      population: row.population,
      situation: role === 'PUBLIC' ? '' : row.situation,
      justification: role === 'PUBLIC' ? '' : row.justification,
      createdAt: iso(row.created_at),
      revisions: (correctionsByRequest.get(row.id) ?? []).map(({ version, reason }) => ({
        version,
        reason,
      })),
      lines: (needsByRequest.get(row.id) ?? []).map(({ product_id, quantity }) => ({
        productId: product_id,
        quantity,
      })),
    })),
    assignments: assignments.map((row) => ({
      id: row.id,
      code: requestById.get(row.request_id).public_code,
      requestId: row.request_id,
      ngoId: row.ngo_id,
      warehouseId: row.warehouse_id,
      dispatchId: row.dispatch_id ?? undefined,
      state:
        row.state === 'PREPARADA'
          ? 'RESERVADA'
          : row.state === 'ASUMIDA'
            ? 'SALIDA_AUTORIZADA'
            : row.state,
      createdAt: iso(row.created_at),
      preparedAt: iso(row.prepared_at),
      preparedBy: row.prepared_by ?? undefined,
      version: row.version,
      preparationVersion: row.version,
      lines: row.lines.map((line) => ({
        ...line,
        allocations: (allocationsByAssignment.get(row.id) ?? [])
          .filter((a) => a.product_id === line.productId)
          .map((a) => ({
            lotId: a.lot_id,
            quantity: a.quantity,
            withdrawn: a.withdrawn,
            released: a.released,
          })),
      })),
    })),
    dispatches: shipments.map((row) => {
      const request = requestById.get(row.request_id),
        assembly = assignmentById.get(row.assignment_id);
      const held = pendingHandoff.get(row.id),
        returning = pendingReturn.get(row.id);
      const physical = Boolean(row.withdrawn_at);
      const activity = eventsByObject.get(row.id) ?? [];
      const departure = activity.find((event) => event.type.startsWith('RETIRO_'));
      const lines = physical
        ? row.lines
            .filter((line) => line.sent > 0)
            .map((line) => ({ productId: line.productId, quantity: line.sent }))
        : assembly.lines
            .filter((line) => line.quantity > line.released)
            .map((line) => ({
              productId: line.productId,
              quantity: line.quantity - line.released,
            }));
      return {
        id: row.id,
        code: request.public_code,
        publicCode: row.public_code,
        assignmentId: row.assignment_id,
        requestId: row.request_id,
        communeId: request.community_id,
        ngoId: row.ngo_id,
        warehouseId: row.warehouse_id,
        brigadeId: row.brigade_id,
        version: row.version,
        state: row.state,
        createdAt: iso(row.created_at),
        acceptedAt: row.accepted_by ? iso(row.created_at) : undefined,
        acceptedBy: row.accepted_by ?? undefined,
        withdrawnAt: iso(row.withdrawn_at),
        arrivedAt: iso(row.arrived_at),
        lines,
        destination: role === 'PUBLIC' ? undefined : destination(request),
        originAtWithdrawal:
          role === 'PUBLIC' || !physical
            ? undefined
            : {
                name: row.origin_name,
                position: [row.origin_latitude, row.origin_longitude],
                reference: row.origin_reference,
                source: 'REGISTRO_DEL_ALMACEN',
              },
        routeVerification:
          row.verified_at && role !== 'PUBLIC'
            ? {
                at: iso(row.verified_at),
                available: row.verified_available,
                source: row.verified_source,
                location: row.verified_location,
              }
            : undefined,
        withdrawal:
          departure && role !== 'PUBLIC'
            ? {
                ...departure.detail,
                at: departure.at,
                partial: departure.type === 'RETIRO_PARCIAL_CONFIRMADO',
              }
            : undefined,
        incidents: activity
          .filter((event) => ['INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT'].includes(event.type))
          .map((event) => ({ ...event.detail, id: event.id, at: event.at })),
        pendingHandoff: held
          ? {
              id: held.id,
              brigadeId: held.to_brigade,
              reason: held.reason,
              location: held.location,
            }
          : undefined,
        pendingReturn: returning
          ? {
              id: returning.id,
              lines: returning.lines,
              reason: returning.reason,
              location: returning.location,
            }
          : undefined,
        returns: [
          {
            lines: row.lines
              .filter((line) => line.returned > 0)
              .map((line) => ({ productId: line.productId, quantity: line.returned })),
          },
        ].filter((entry) => entry.lines.length),
        losses: [
          {
            lines: row.lines
              .filter((line) => line.lost > 0)
              .map((line) => ({ productId: line.productId, quantity: line.lost })),
          },
        ].filter((entry) => entry.lines.length),
      };
    }),
    receipts: receipts.map((row) => {
      const lines = (receiptLinesByReceipt.get(row.id) ?? []).map((line) => ({
        productId: line.product_id,
        conforming: line.conforming,
        damaged: line.damaged,
        wrong: line.wrong,
        missing: line.missing,
        excludedBeforeReceipt: line.excluded_before,
        reason: role === 'PUBLIC' ? '' : line.reason,
        ...(line.replacement_quantity && {
          replacement: { damaged: line.damaged, wrong: line.wrong, missing: line.missing },
        }),
      }));
      return {
        id: row.id,
        dispatchId: row.dispatch_id,
        requestId: row.request_id,
        communeId: requestById.get(row.request_id).community_id,
        confirmedAt: iso(row.confirmed_at),
        confirmedBy: role === 'COM' ? row.person : undefined,
        version: row.version,
        evidence: row.has_evidence ? { name: row.evidence_name } : undefined,
        lines,
        observation: role === 'PUBLIC' ? '' : row.observation,
        final: row.final,
        state: row.final
          ? lines.some((l) => l.damaged + l.wrong + l.missing)
            ? 'CON_OBSERVACIONES'
            : 'CONFORME'
          : 'PARCIAL',
      };
    }),
    lots: lots.map((row) => ({
      id: row.id,
      ngoId: row.ngo_id,
      warehouseId: row.warehouse_id,
      productId: row.product_id,
      batch: row.batch,
      expiry: iso(row.expiry)?.slice(0, 10) ?? null,
      condition: row.condition,
      physical: row.physical,
      reserved: row.reserved,
      version: row.version,
      createdAt: iso(row.created_at),
    })),
    caps: Object.fromEntries(
      caps.map((row) => [row.ngo_id + ':' + row.product_id, row.max_quantity]),
    ),
    proposals: [],
    audit: events,
    ...(regionCounts ? { regionCounts } : {}),
  };
}

function destination(row) {
  return {
    kind: row.center_id ? 'CENTER' : 'COMMUNITY',
    ...(row.center_id && { centerId: row.center_id }),
    communeId: row.community_id,
    name: row.destination_name,
    position: [row.destination_latitude, row.destination_longitude],
    reference: row.destination_reference,
    source: 'DECLARADA_POR_USUARIO',
  };
}

const eventNames = {
  APORTE_RESERVADO: 'APORTE_ELEGIDO_Y_RESERVADO',
  TRASLADO_ASUMIDO: 'ENTREGA_ASUMIDA',
  INCIDENCIA_REGISTRADA: 'DISPATCH_INCIDENT',
  TRASLADO_REANUDADO: 'RESUME_DISPATCH',
  CUSTODIA_TRANSFERIDA: 'ACCEPT_HANDOFF',
  DEVOLUCION_SOLICITADA: 'REQUEST_RETURN',
  DEVOLUCION_CONFIRMADA: 'ACCEPT_RETURN',
  PERDIDA_CONCILIADA: 'RESOLVE_LOSS',
  LOTE_CONCILIADO: 'AJUSTE_INVENTARIO',
  LOTE_ACTUALIZADO: 'AJUSTE_INVENTARIO',
};
function browserEvent(record, role) {
  const data = record.data.detail ?? record.data;
  const type =
    record.event_type === 'RETIRO_REGISTRADO'
      ? data.partial
        ? 'RETIRO_PARCIAL_CONFIRMADO'
        : 'RETIRO_COMPLETO_CONFIRMADO'
      : (eventNames[record.event_type] ?? record.event_type);
  const lines = data.sent
    ? Object.entries(data.sent).map(([productId, quantity]) => ({ productId, quantity }))
    : Array.isArray(data.lines)
      ? data.lines.map(({ productId, quantity, conforming, damaged, wrong, missing }) => ({
          productId,
          quantity,
          conforming,
          damaged,
          wrong,
          missing,
        }))
      : undefined;
  return {
    id: record.seq,
    at: iso(record.occurred_at),
    type,
    objectId: record.entity_id,
    ...(role !== 'PUBLIC' && { actor: record.actor_name, userId: record.actor_id }),
    role: record.actor_role,
    entityId: record.organization_id,
    detail: { ...(role !== 'PUBLIC' ? data : {}), requestId: record.request_id, lines },
  };
}
