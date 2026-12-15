import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';
import type { Queryable } from '../../infra/database.ts';

const ALLOWED_CASE_STAGES = new Set(['all', 'open', 'transit', 'delivered']);
const ALLOWED_CATEGORIES = new Set([
  'all',
  'ingresos',
  'solicitudes',
  'aportes',
  'traslados',
  'entregas',
  'incidencias',
]);

const CATEGORY_LABELS: Record<string, string> = {
  ingresos: 'Ingreso',
  solicitudes: 'Solicitud',
  aportes: 'Aporte',
  traslados: 'Traslado',
  entregas: 'Entrega',
  incidencias: 'Incidencia',
};

const INCIDENT_ACTION_LABELS: Record<string, string> = {
  RUTA_BLOQUEADA: 'Acceso bloqueado',
  INTERRUPCION: 'Interrupción temporal',
  ENTREGA_FALLIDA: 'Entrega no realizada',
  RETIRO_IMPOSIBLE: 'Retiro no realizado',
};

const AUDIT_PUBLIC_MAP: Record<string, { category: string; label: string }> = {
  INGRESO_INVENTARIO: { category: 'ingresos', label: 'Ingreso de stock' },
  AJUSTE_INVENTARIO: { category: 'ingresos', label: 'Ajuste de stock' },
  DEVOLUCION_FISICA_INVENTARIO: {
    category: 'incidencias',
    label: 'Reingreso al almacén',
  },
  SOLICITUD_PRESENTADA: { category: 'solicitudes', label: 'Solicitud registrada' },
  SOLICITUD_CORREGIDA: { category: 'solicitudes', label: 'Solicitud actualizada' },
  PROPUESTA_APROBADA_Y_RESERVADA: { category: 'aportes', label: 'Ayuda reservada' },
  APORTE_ELEGIDO_Y_RESERVADO: { category: 'aportes', label: 'Ayuda reservada' },
  APORTE_PREPARADO: { category: 'aportes', label: 'Carga preparada' },
  RESERVA_LIBERADA: { category: 'incidencias', label: 'Reserva liberada' },
  ENTREGA_ASUMIDA: { category: 'traslados', label: 'Traslado asignado' },
  ASIGNACION_ANTERIOR_ACEPTADA: { category: 'traslados', label: 'Traslado asignado' },
  RETIRO_COMPLETO_CONFIRMADO: { category: 'traslados', label: 'Salida en traslado' },
  RETIRO_PARCIAL_CONFIRMADO: { category: 'traslados', label: 'Retiro parcial' },
  RETIRO_IMPOSIBLE: { category: 'incidencias', label: 'Retiro no realizado' },
  LLEGADA_REGISTRADA: { category: 'traslados', label: 'Llegada a destino' },
  ACCEPT_HANDOFF: { category: 'traslados', label: 'Relevo en traslado' },
  RESUME_DISPATCH: { category: 'traslados', label: 'Traslado reanudado' },
  RECEPCION_CONFORME: { category: 'entregas', label: 'Entrega confirmada' },
  RECEPCION_CON_OBSERVACIONES: {
    category: 'entregas',
    label: 'Entrega con observaciones',
  },
  RECEPCION_PARCIAL: { category: 'entregas', label: 'Verificando entrega' },
  DISPATCH_INCIDENT: { category: 'incidencias', label: 'Traslado detenido' },
  REQUEST_RETURN: { category: 'incidencias', label: 'Devolución iniciada' },
  ACCEPT_RETURN: { category: 'incidencias', label: 'Devuelto al almacén' },
  RESOLVE_LOSS: { category: 'incidencias', label: 'Diferencia conciliada' },
};

const DB_TO_PUBLIC_EVENT: Record<string, string> = {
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

const PUBLIC_DB_EVENT_TYPES = [
  'INGRESO_INVENTARIO',
  'AJUSTE_INVENTARIO',
  'LOTE_CONCILIADO',
  'LOTE_ACTUALIZADO',
  'DEVOLUCION_FISICA_INVENTARIO',
  'SOLICITUD_PRESENTADA',
  'SOLICITUD_CORREGIDA',
  'PROPUESTA_APROBADA_Y_RESERVADA',
  'APORTE_ELEGIDO_Y_RESERVADO',
  'APORTE_RESERVADO',
  'APORTE_PREPARADO',
  'RESERVA_LIBERADA',
  'ENTREGA_ASUMIDA',
  'TRASLADO_ASUMIDO',
  'ASIGNACION_ANTERIOR_ACEPTADA',
  'RETIRO_REGISTRADO',
  'RETIRO_COMPLETO_CONFIRMADO',
  'RETIRO_PARCIAL_CONFIRMADO',
  'RETIRO_IMPOSIBLE',
  'LLEGADA_REGISTRADA',
  'ACCEPT_HANDOFF',
  'CUSTODIA_TRANSFERIDA',
  'RESUME_DISPATCH',
  'TRASLADO_REANUDADO',
  'RECEPCION_CONFORME',
  'RECEPCION_CON_OBSERVACIONES',
  'RECEPCION_PARCIAL',
  'DISPATCH_INCIDENT',
  'INCIDENCIA_REGISTRADA',
  'REQUEST_RETURN',
  'DEVOLUCION_SOLICITADA',
  'ACCEPT_RETURN',
  'DEVOLUCION_CONFIRMADA',
  'RESOLVE_LOSS',
  'PERDIDA_CONCILIADA',
];

const DISPATCH_STATE_LABELS: Record<string, string> = {
  AUTORIZADO: 'Listo para recojo',
  EN_TRANSITO: 'En camino con brigada',
  LLEGADA_REGISTRADA: 'Llegó · esperando confirmación',
  INTERRUMPIDO: 'Traslado interrumpido',
  RETIRO_IMPOSIBLE: 'Retiro no realizado',
  DEVUELTO: 'Carga devuelta a acopio',
  CONCILIADO: 'Cerrado y conciliado',
  CANCELADO: 'Traslado cancelado',
};

const iso = (stamp: Date | string | null | undefined) =>
  stamp instanceof Date ? stamp.toISOString() : (stamp ?? null);

interface CaseRow {
  id: string;
  code: string;
  community_name: string;
  commune_name: string;
  province_name: string;
  department_name: string;
  created_at: Date;
  updated_at: Date;
  units_requested: number;
  units_committed: number;
  units_withdrawn: number;
  units_delivered: number;
  units_confirmed: number;
  units_partial_verified: number;
  units_partial_pending: number;
  units_in_attention: number;
  units_differences: number;
  units_interrupted: number;
  units_waiting: number;
  has_commitment: boolean;
  has_prepared: boolean;
  has_in_transit: boolean;
  has_arrival: boolean;
  has_confirmed: boolean;
  has_partial_receipt: boolean;
  has_interrupted: boolean;
  has_observations: boolean;
  has_closed_without_receipt: boolean;
  active_dispatches_count: number;
  dispatch_refs: Array<{ id: string }>;
  items_summary: string;
}

const CASES_BASE_CTE = `
WITH req_lines AS (
  SELECT rl.request_id,
    sum(rl.quantity)::int AS units_requested,
    string_agg(rl.quantity::text || ' ' || p.name, ', ' ORDER BY rl.product_id) AS items_summary
  FROM logistics.request_lines rl
  JOIN logistics.products p ON p.id = rl.product_id
  WHERE rl.quantity > 0
  GROUP BY rl.request_id
),
assign_agg AS (
  SELECT a.request_id,
    count(*) FILTER (WHERE a.state NOT IN ('LIBERADA', 'CANCELADA', 'CON_INCIDENCIA'))::int AS active_assignments,
    bool_or(a.prepared_at IS NOT NULL) FILTER (WHERE a.state NOT IN ('LIBERADA', 'CANCELADA', 'CON_INCIDENCIA')) AS has_prepared_assign,
    max(coalesce(a.prepared_at, a.created_at)) FILTER (WHERE a.state NOT IN ('LIBERADA', 'CANCELADA')) AS last_assign_at
  FROM logistics.assignments a
  GROUP BY a.request_id
),
committed_agg AS (
  SELECT al.request_id,
    coalesce(sum(greatest(al.quantity - al.released - coalesce(rep.quantity, 0), 0)), 0)::int AS units_committed
  FROM logistics.assignment_lines al
  JOIN logistics.request_lines rl ON rl.request_id = al.request_id AND rl.product_id = al.product_id AND rl.quantity > 0
  LEFT JOIN logistics.dispatches d ON d.assignment_id = al.assignment_id
  LEFT JOIN logistics.receipts x ON x.dispatch_id = d.id
  LEFT JOIN logistics.replacements rep ON rep.receipt_id = x.id AND rep.product_id = al.product_id
  GROUP BY al.request_id
),
withdrawn_agg AS (
  SELECT a.request_id,
    coalesce(sum(dl.sent), 0)::int AS units_withdrawn
  FROM logistics.dispatch_lines dl
  JOIN logistics.dispatches d ON d.id = dl.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN logistics.request_lines rl ON rl.request_id = a.request_id AND rl.product_id = dl.product_id AND rl.quantity > 0
  WHERE d.withdrawn_at IS NOT NULL AND dl.sent > 0
  GROUP BY a.request_id
),
dispatch_agg AS (
  SELECT a.request_id,
    count(*) FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'))::int AS active_dispatches_count,
    bool_or(d.withdrawn_at IS NOT NULL OR d.state IN ('EN_TRANSITO', 'LLEGADA_REGISTRADA'))
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')) AS has_in_transit,
    bool_or(d.arrived_at IS NOT NULL OR d.state = 'LLEGADA_REGISTRADA')
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')) AS has_arrival_dispatch,
    bool_or(d.state = 'INTERRUMPIDO')
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')) AS has_interrupted,
    bool_or(d.state IN ('DEVUELTO', 'CANCELADO', 'RETIRO_IMPOSIBLE', 'CONCILIADO')) AS has_closed_without_receipt,
    max(greatest(d.created_at, coalesce(d.withdrawn_at, d.created_at), coalesce(d.arrived_at, d.created_at)))
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE')) AS last_dispatch_at,
    coalesce(
      jsonb_agg(jsonb_build_object('id', d.id) ORDER BY d.created_at, d.id)
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE')),
      '[]'::jsonb
    ) AS dispatch_refs
  FROM logistics.dispatches d
  JOIN logistics.assignments a ON a.id = d.assignment_id
  GROUP BY a.request_id
),
receipt_line_agg AS (
  SELECT l.receipt_id,
    bool_or(l.damaged + l.wrong + l.missing > 0) AS has_diff
  FROM logistics.receipt_lines l
  GROUP BY l.receipt_id
),
delivered_agg AS (
  SELECT a.request_id,
    coalesce(sum(l.conforming), 0)::int AS units_delivered
  FROM logistics.receipt_lines l
  JOIN logistics.dispatches d ON d.id = l.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN logistics.request_lines rl ON rl.request_id = a.request_id AND rl.product_id = l.product_id AND rl.quantity > 0
  GROUP BY a.request_id
),
receipt_agg AS (
  SELECT a.request_id,
    count(*)::int AS receipts_count,
    count(*) FILTER (WHERE x.final)::int AS final_receipts_count,
    bool_or(x.final AND coalesce(rla.has_diff, false)) AS has_observations,
    max(x.confirmed_at) AS last_receipt_at
  FROM logistics.receipts x
  JOIN logistics.dispatches d ON d.id = x.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  LEFT JOIN receipt_line_agg rla ON rla.receipt_id = x.id
  GROUP BY a.request_id
),
dispatch_prod_lines AS (
  SELECT a.request_id, d.id AS dispatch_id, d.state, dl.product_id, dl.sent AS qty
  FROM logistics.dispatches d
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN logistics.dispatch_lines dl ON dl.dispatch_id = d.id AND dl.sent > 0
  WHERE d.withdrawn_at IS NOT NULL
    AND d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')
  UNION ALL
  SELECT a.request_id, d.id AS dispatch_id, d.state, al.product_id, (al.quantity - al.released) AS qty
  FROM logistics.dispatches d
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN logistics.assignment_lines al ON al.assignment_id = d.assignment_id AND al.quantity > al.released
  WHERE d.withdrawn_at IS NULL
    AND d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')
),
disp_prod AS (
  SELECT dpl.request_id, dpl.product_id,
    coalesce(sum(dpl.qty), 0)::int AS active_disp_qty,
    coalesce(sum(dpl.qty) FILTER (WHERE dpl.state = 'INTERRUMPIDO'), 0)::int AS interrupted_qty,
    coalesce(sum(dpl.qty) FILTER (WHERE x.id IS NOT NULL AND NOT x.final), 0)::int AS partial_line_total,
    coalesce(sum(coalesce(rline.conforming, 0)) FILTER (WHERE x.id IS NOT NULL AND NOT x.final), 0)::int AS partial_verified,
    coalesce(sum(coalesce(rline.damaged + rline.wrong + rline.missing, 0)) FILTER (WHERE x.id IS NOT NULL AND NOT x.final), 0)::int AS partial_diff
  FROM dispatch_prod_lines dpl
  LEFT JOIN logistics.receipts x ON x.dispatch_id = dpl.dispatch_id
  LEFT JOIN logistics.receipt_lines rline ON rline.receipt_id = x.id AND rline.product_id = dpl.product_id
  GROUP BY dpl.request_id, dpl.product_id
),
commit_prod AS (
  SELECT a.request_id, al.product_id,
    coalesce(sum(greatest(al.quantity - al.released, 0)), 0)::int AS active_commit_qty
  FROM logistics.assignments a
  JOIN logistics.assignment_lines al ON al.assignment_id = a.id
  WHERE a.state NOT IN ('LIBERADA', 'CANCELADA', 'CON_INCIDENCIA')
    AND NOT EXISTS (SELECT 1 FROM logistics.dispatches d WHERE d.assignment_id = a.id)
  GROUP BY a.request_id, al.product_id
),
final_receipt_prod AS (
  SELECT a.request_id, l.product_id,
    coalesce(sum(l.conforming), 0)::int AS final_confirmed,
    coalesce(sum(l.damaged + l.wrong + l.missing), 0)::int AS final_diff
  FROM logistics.receipt_lines l
  JOIN logistics.receipts x ON x.id = l.receipt_id AND x.final
  JOIN logistics.dispatches d ON d.id = x.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  GROUP BY a.request_id, l.product_id
),
prod_buckets AS (
  SELECT
    rl.request_id,
    rl.quantity AS requested,
    coalesce(frp.final_confirmed, 0) AS fc,
    coalesce(dp.partial_verified, 0) AS pv,
    (coalesce(frp.final_diff, 0) + coalesce(dp.partial_diff, 0)) AS diff,
    greatest(coalesce(dp.partial_line_total, 0) - coalesce(dp.partial_verified, 0) - coalesce(dp.partial_diff, 0), 0) AS pp,
    coalesce(dp.interrupted_qty, 0) AS intr,
    greatest(
      coalesce(dp.active_disp_qty, 0) + coalesce(cp.active_commit_qty, 0),
      coalesce(frp.final_confirmed, 0) + coalesce(dp.partial_verified, 0) + coalesce(frp.final_diff, 0) + coalesce(dp.partial_diff, 0)
    ) AS covered
  FROM logistics.request_lines rl
  LEFT JOIN disp_prod dp ON dp.request_id = rl.request_id AND dp.product_id = rl.product_id
  LEFT JOIN commit_prod cp ON cp.request_id = rl.request_id AND cp.product_id = rl.product_id
  LEFT JOIN final_receipt_prod frp ON frp.request_id = rl.request_id AND frp.product_id = rl.product_id
  WHERE rl.quantity > 0
),
coverage_agg AS (
  SELECT
    pb.request_id,
    coalesce(sum(pb.fc), 0)::int AS units_confirmed,
    coalesce(sum(pb.pv), 0)::int AS units_partial_verified,
    coalesce(sum(pb.pp), 0)::int AS units_partial_pending,
    coalesce(sum(greatest(pb.covered - pb.fc - pb.pv - pb.pp - pb.diff - pb.intr, 0)), 0)::int AS units_in_attention,
    coalesce(sum(pb.diff), 0)::int AS units_differences,
    coalesce(sum(pb.intr), 0)::int AS units_interrupted,
    coalesce(sum(greatest(pb.requested - pb.covered, 0)), 0)::int AS units_waiting
  FROM prod_buckets pb
  GROUP BY pb.request_id
),
case_rows AS (
  SELECT
    r.id,
    r.public_code AS code,
    o.name AS community_name,
    t.name AS commune_name,
    p.name AS province_name,
    dep.name AS department_name,
    r.created_at,
    greatest(
      r.created_at,
      coalesce(aa.last_assign_at, r.created_at),
      coalesce(da.last_dispatch_at, r.created_at),
      coalesce(ra.last_receipt_at, r.created_at)
    ) AS updated_at,
    coalesce(rl.units_requested, 0) AS units_requested,
    coalesce(ca.units_committed, 0) AS units_committed,
    coalesce(wa.units_withdrawn, 0) AS units_withdrawn,
    coalesce(dla.units_delivered, 0) AS units_delivered,
    coalesce(cov.units_confirmed, 0) AS units_confirmed,
    coalesce(cov.units_partial_verified, 0) AS units_partial_verified,
    coalesce(cov.units_partial_pending, 0) AS units_partial_pending,
    coalesce(cov.units_in_attention, 0) AS units_in_attention,
    coalesce(cov.units_differences, 0) AS units_differences,
    coalesce(cov.units_interrupted, 0) AS units_interrupted,
    coalesce(cov.units_waiting, coalesce(rl.units_requested, 0)) AS units_waiting,
    (coalesce(ca.units_committed, 0) > 0 OR coalesce(aa.active_assignments, 0) > 0) AS has_commitment,
    (coalesce(aa.has_prepared_assign, false) OR coalesce(da.active_dispatches_count, 0) > 0) AS has_prepared,
    coalesce(da.has_in_transit, false) AS has_in_transit,
    (coalesce(da.has_arrival_dispatch, false) OR coalesce(ra.receipts_count, 0) > 0) AS has_arrival,
    (coalesce(ra.final_receipts_count, 0) > 0 AND coalesce(ra.receipts_count, 0) = coalesce(ra.final_receipts_count, 0)) AS has_confirmed,
    (coalesce(ra.receipts_count, 0) > coalesce(ra.final_receipts_count, 0)) AS has_partial_receipt,
    coalesce(da.has_interrupted, false) AS has_interrupted,
    coalesce(ra.has_observations, false) AS has_observations,
    coalesce(da.has_closed_without_receipt, false) AS has_closed_without_receipt,
    coalesce(da.active_dispatches_count, 0) AS active_dispatches_count,
    coalesce(da.dispatch_refs, '[]'::jsonb) AS dispatch_refs,
    coalesce(rl.items_summary, '') AS items_summary
  FROM logistics.requests r
  JOIN org.organizations o ON o.id = r.community_id
  JOIN territory.districts t ON t.code = o.district_code
  JOIN territory.provinces p ON p.code = t.province_code
  JOIN territory.departments dep ON dep.code = p.department_code
  LEFT JOIN req_lines rl ON rl.request_id = r.id
  LEFT JOIN assign_agg aa ON aa.request_id = r.id
  LEFT JOIN committed_agg ca ON ca.request_id = r.id
  LEFT JOIN withdrawn_agg wa ON wa.request_id = r.id
  LEFT JOIN dispatch_agg da ON da.request_id = r.id
  LEFT JOIN delivered_agg dla ON dla.request_id = r.id
  LEFT JOIN receipt_agg ra ON ra.request_id = r.id
  LEFT JOIN coverage_agg cov ON cov.request_id = r.id
)
`;

function classifyCase(row: CaseRow) {
  const unitsConfirmed = Number(row.units_confirmed ?? 0);
  const unitsPartialVerified = Number(row.units_partial_verified ?? 0);
  const unitsPartialPending = Number(row.units_partial_pending ?? 0);
  const unitsInAttention = Number(row.units_in_attention ?? 0);
  const unitsDifferences = Number(row.units_differences ?? 0);
  const unitsInterrupted = Number(row.units_interrupted ?? 0);
  const unitsWaiting = Number(row.units_waiting ?? 0);
  const unitsRequested = Number(row.units_requested ?? 0);
  const isDeliveredComplete =
    row.has_confirmed &&
    !row.has_partial_receipt &&
    unitsRequested > 0 &&
    unitsConfirmed >= unitsRequested &&
    unitsDifferences === 0 &&
    unitsWaiting === 0 &&
    unitsInAttention === 0 &&
    unitsInterrupted === 0 &&
    unitsPartialPending === 0 &&
    unitsPartialVerified === 0;
  const hasAnyActiveAid =
    unitsConfirmed > 0 ||
    unitsPartialVerified > 0 ||
    unitsPartialPending > 0 ||
    unitsInAttention > 0 ||
    unitsInterrupted > 0 ||
    row.has_partial_receipt;

  let stage = 1;
  let stageLabel = 'Solicitud registrada';
  let state = 'PRESENTADA';
  const stageBucket: 'open' | 'transit' | 'delivered' = isDeliveredComplete
    ? 'delivered'
    : hasAnyActiveAid
      ? 'transit'
      : 'open';

  if (row.has_confirmed && row.units_delivered >= row.units_requested) {
    stage = 5;
    stageLabel = row.has_observations ? 'Entregada con observaciones' : 'Entregada y confirmada';
    state = row.has_observations ? 'CON_OBSERVACIONES' : 'ENTREGADA';
  } else if (row.has_confirmed) {
    stage = 5;
    stageLabel = row.has_observations
      ? 'Recepción final con observaciones'
      : 'Recepción final de parte de la ayuda';
    state = row.has_observations ? 'CON_OBSERVACIONES' : 'PARCIAL';
  } else if (row.has_partial_receipt) {
    stage = 5;
    stageLabel = 'Recepción parcial · falta confirmación final';
    state = 'PARCIAL';
  } else if (row.has_interrupted) {
    stage = 4;
    stageLabel = 'Traslado con incidencia en ruta';
    state = 'INTERRUMPIDO';
  } else if (row.has_arrival) {
    stage = 4;
    stageLabel = 'Llegó · falta confirmar la recepción';
    state = 'LLEGADA_REGISTRADA';
  } else if (row.has_in_transit) {
    stage = 4;
    stageLabel = 'En camino con brigada';
    state = 'EN_TRANSITO';
  } else if (row.has_prepared) {
    stage = 3;
    stageLabel = row.active_dispatches_count
      ? 'Lista para recoger · brigada asignada'
      : 'Lista para recoger';
    state = 'PREPARADA';
  } else if (row.has_commitment) {
    stage = 2;
    stageLabel = 'Ayuda comprometida por ONG';
    state = 'EN_ATENCION';
  } else if (row.has_closed_without_receipt) {
    stage = 1;
    stageLabel = 'Sin confirmación de recepción';
    state = 'SIN_CONFIRMACION';
  }

  const dispatchCodes = (row.dispatch_refs ?? []).map((ref) =>
    publicTrackingCode('dispatch', ref.id),
  );

  return {
    code: row.code,
    dispatchCodes,
    communeName: row.commune_name || 'Comunidad',
    zone: 'Piura',
    emergencyId: null,
    emergencyName: null,
    stage,
    stageLabel,
    stageBucket,
    progressPercent: row.has_partial_receipt ? 80 : Math.round((stage / 5) * 100),
    state,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    itemsSummary: row.items_summary,
    unitsRequested: Number(row.units_requested),
    unitsCommitted: Number(row.units_committed),
    unitsDelivered: Number(row.units_delivered),
    unitsConfirmed,
    unitsPartialVerified,
    unitsPartialPending,
    unitsInAttention,
    unitsDifferences,
    unitsInterrupted,
    unitsWaiting,
    hasPartialReceipt: Boolean(row.has_partial_receipt),
    hasClosedWithoutReceipt: Boolean(row.has_closed_without_receipt),
    hasObservations: Boolean(row.has_observations),
  };
}

export async function queryPublicSummarySql(db: Queryable) {
  const {
    rows: [totalsRow],
  } = await db.query<{
    requests_total: number;
    requests_open: number;
    requests_attended: number;
    units_requested: number;
    units_committed: number;
    units_delivered: number;
    communities_reached: number;
    dispatches_active: number;
    dispatches_in_transit: number;
    deliveries_confirmed: number;
    organizations_active: number;
    brigades_active: number;
    transactions_total: number;
    last_tx_at: Date | null;
    last_case_at: Date | null;
  }>(
    `${CASES_BASE_CTE}
    SELECT
      (SELECT count(*)::int FROM case_rows) AS requests_total,
      (SELECT count(*)::int FROM case_rows WHERE NOT has_confirmed AND NOT has_partial_receipt) AS requests_open,
      (SELECT count(*)::int FROM case_rows WHERE has_confirmed AND (units_delivered >= units_requested OR has_observations)) AS requests_attended,
      (SELECT coalesce(sum(units_requested), 0)::int FROM case_rows) AS units_requested,
      (SELECT coalesce(sum(units_committed), 0)::int FROM case_rows) AS units_committed,
      (SELECT coalesce(sum(units_delivered), 0)::int FROM case_rows) AS units_delivered,
      (SELECT count(DISTINCT community_id)::int FROM logistics.requests) AS communities_reached,
      (SELECT count(*)::int FROM logistics.dispatches d
        WHERE d.state IN ('AUTORIZADO', 'EN_TRANSITO', 'LLEGADA_REGISTRADA', 'INTERRUMPIDO')
          AND NOT EXISTS (SELECT 1 FROM logistics.receipts x WHERE x.dispatch_id = d.id AND x.final)) AS dispatches_active,
      (SELECT count(*)::int FROM logistics.dispatches WHERE state = 'EN_TRANSITO') AS dispatches_in_transit,
      (SELECT count(*)::int FROM logistics.receipts WHERE final) AS deliveries_confirmed,
      (SELECT count(*)::int FROM org.organizations WHERE kind = 'ONG') AS organizations_active,
      (SELECT count(*)::int FROM org.organizations WHERE kind = 'BRI') AS brigades_active,
      (SELECT count(*)::int FROM audit.events e
        WHERE e.public_category IS NOT NULL
          AND e.request_id IS NOT NULL
          AND e.event_type = ANY($1::text[])) AS transactions_total,
      (SELECT max(e.occurred_at) FROM audit.events e
        WHERE e.public_category IS NOT NULL
          AND e.request_id IS NOT NULL
          AND e.event_type = ANY($1::text[])) AS last_tx_at,
      (SELECT max(updated_at) FROM case_rows) AS last_case_at`,
    [PUBLIC_DB_EVENT_TYPES],
  );

  const { rows: recentRows } = await db.query<CaseRow>(
    `${CASES_BASE_CTE}
    SELECT * FROM case_rows ORDER BY updated_at DESC, id ASC LIMIT 12`,
  );

  const recentCases = recentRows.map(classifyCase);
  return {
    updatedAt:
      iso(totalsRow?.last_tx_at) ?? iso(totalsRow?.last_case_at) ?? new Date().toISOString(),
    totals: {
      emergenciesActive: 0,
      requestsTotal: totalsRow?.requests_total ?? 0,
      requestsOpen: totalsRow?.requests_open ?? 0,
      requestsAttended: totalsRow?.requests_attended ?? 0,
      dispatchesActive: totalsRow?.dispatches_active ?? 0,
      dispatchesInTransit: totalsRow?.dispatches_in_transit ?? 0,
      deliveriesConfirmed: totalsRow?.deliveries_confirmed ?? 0,
      unitsRequested: totalsRow?.units_requested ?? 0,
      unitsCommitted: totalsRow?.units_committed ?? 0,
      unitsDelivered: totalsRow?.units_delivered ?? 0,
      communitiesReached: totalsRow?.communities_reached ?? 0,
      organizationsActive: totalsRow?.organizations_active ?? 0,
      brigadesActive: totalsRow?.brigades_active ?? 0,
      transactionsTotal: totalsRow?.transactions_total ?? 0,
    },
    emergencies: [],
    recentCases,
  };
}

const STAGE_BUCKET_SQL = `CASE
  WHEN has_confirmed
    AND NOT has_partial_receipt
    AND units_requested > 0
    AND units_confirmed >= units_requested
    AND units_differences = 0
    AND units_waiting = 0
    AND units_in_attention = 0
    AND units_interrupted = 0
    AND units_partial_pending = 0
    AND units_partial_verified = 0
  THEN 'delivered'
  WHEN units_confirmed > 0
    OR units_partial_verified > 0
    OR units_partial_pending > 0
    OR units_in_attention > 0
    OR units_interrupted > 0
    OR has_partial_receipt
  THEN 'transit'
  ELSE 'open'
END`;

const CASE_SORT_SQL: Record<string, { inner: string; outer: string }> = {
  recent: { inner: 'f.created_at DESC, f.id ASC', outer: 's.created_at DESC, s.id ASC' },
  oldest: { inner: 'f.created_at ASC, f.id ASC', outer: 's.created_at ASC, s.id ASC' },
  updated: { inner: 'f.updated_at DESC, f.id ASC', outer: 's.updated_at DESC, s.id ASC' },
};

function cleanIsoDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return value;
}

export async function queryPublicCasesSql(
  db: Queryable,
  params: {
    page?: number;
    pageSize?: number;
    stage?: string;
    q?: string;
    sort?: string;
    from?: string;
    to?: string;
  } = {},
) {
  const stage =
    typeof params.stage === 'string' &&
    ALLOWED_CASE_STAGES.has(params.stage) &&
    params.stage !== 'all'
      ? params.stage
      : null;
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 60).toLowerCase() : '';
  const sortKey =
    typeof params.sort === 'string' && Object.hasOwn(CASE_SORT_SQL, params.sort)
      ? params.sort
      : 'recent';
  const orderSql = CASE_SORT_SQL[sortKey];
  let fromDate = cleanIsoDate(params.from);
  let toDate = cleanIsoDate(params.to);
  if (fromDate && toDate && fromDate > toDate) [fromDate, toDate] = [toDate, fromDate];
  const requestedSize = Number.parseInt(String(params.pageSize ?? 12), 10) || 12;
  const pageSize = Math.min(48, Math.max(1, requestedSize));
  const requestedPage = Math.max(1, Number.parseInt(String(params.page ?? 1), 10) || 1);

  const {
    rows: [countsRow],
  } = await db.query<{ all: number; open: number; transit: number; delivered: number }>(
    `${CASES_BASE_CTE},
    bucketed AS (SELECT ${STAGE_BUCKET_SQL} AS bucket FROM case_rows)
    SELECT
      count(*)::int AS all,
      count(*) FILTER (WHERE bucket = 'open')::int AS open,
      count(*) FILTER (WHERE bucket = 'transit')::int AS transit,
      count(*) FILTER (WHERE bucket = 'delivered')::int AS delivered
    FROM bucketed`,
  );

  // If q looks like a dispatch code ENV-..., resolve matching request_ids so search matches synthetic dispatch codes too
  let dispatchMatchIds: string[] = [];
  if (q && /^env-?[a-z0-9]*$/i.test(q)) {
    const { rows: dispatches } = await db.query<{
      id: string;
      request_id: string;
    }>(
      `SELECT d.id, a.request_id
       FROM logistics.dispatches d
       JOIN logistics.assignments a ON a.id = d.assignment_id
       WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE')`,
    );
    dispatchMatchIds = dispatches
      .filter((d) => publicTrackingCode('dispatch', d.id).toLowerCase().includes(q))
      .map((d) => d.request_id);
  }

  const pattern = q ? `%${q.replace(/[%_\\]/g, '\\$&')}%` : null;
  const { rows } = await db.query<
    CaseRow & { total_count: number; receipt_confirmed_at: Date | null }
  >(
    `${CASES_BASE_CTE},
    filtered AS (
      SELECT *, ${STAGE_BUCKET_SQL} AS stage_bucket
      FROM case_rows
      WHERE ($1::text IS NULL OR ${STAGE_BUCKET_SQL} = $1)
        AND (
          $2::text IS NULL
          OR lower(code) LIKE $2 ESCAPE '\\'
          OR lower(community_name) LIKE $2 ESCAPE '\\'
          OR lower(commune_name) LIKE $2 ESCAPE '\\'
          OR lower(province_name) LIKE $2 ESCAPE '\\'
          OR lower(department_name) LIKE $2 ESCAPE '\\'
          OR lower(items_summary) LIKE $2 ESCAPE '\\'
          OR id = ANY($3::uuid[])
        )
        AND ($6::date IS NULL OR created_at >= ($6::date::timestamp AT TIME ZONE 'America/Lima'))
        AND ($7::date IS NULL OR created_at < (($7::date + 1)::timestamp AT TIME ZONE 'America/Lima'))
    ),
    counted AS (SELECT count(*)::int AS total_count FROM filtered),
    bounds AS (
      SELECT total_count,
        least(greatest(1, ceil(total_count::numeric / $4)::int), $5) AS effective_page
      FROM counted
    ),
    selected AS (
      SELECT f.*, b.total_count
      FROM filtered f
      CROSS JOIN bounds b
      ORDER BY ${orderSql.inner}
      LIMIT $4 OFFSET (SELECT (effective_page - 1) * $4 FROM bounds)
    ),
    -- A final receipt covers one shipment, not necessarily the whole request.
    fully_received AS (
      SELECT s.id, max(x.confirmed_at) AS confirmed_at
      FROM selected s
      JOIN logistics.assignments a ON a.request_id = s.id AND a.state <> 'LIBERADA'
      LEFT JOIN logistics.dispatches d ON d.assignment_id = a.id
      LEFT JOIN logistics.receipts x ON x.dispatch_id = d.id
      WHERE s.has_confirmed AND NOT s.has_observations
        AND s.units_requested > 0 AND s.units_requested = s.units_delivered
        AND NOT EXISTS (
          SELECT 1 FROM logistics.request_balances b
          WHERE b.request_id = s.id AND b.quantity <> b.received
        )
      GROUP BY s.id, s.active_dispatches_count
      HAVING count(*) = s.active_dispatches_count
        AND bool_and(a.state = 'RECIBIDA' AND d.state = 'LLEGADA_REGISTRADA'
          AND d.arrived_at IS NOT NULL AND x.final IS TRUE AND x.confirmed_at >= d.arrived_at)
    )
    SELECT s.*, r.confirmed_at AS receipt_confirmed_at
    FROM selected s
    LEFT JOIN fully_received r ON r.id = s.id AND NOT EXISTS (
      SELECT 1 FROM logistics.request_revisions rev
      WHERE rev.request_id = s.id AND rev.changed_at > r.confirmed_at
    )
    ORDER BY ${orderSql.outer}`,
    [stage, pattern, dispatchMatchIds, pageSize, requestedPage, fromDate, toDate],
  );

  const total = rows[0]?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, requestedPage);
  const start = (page - 1) * pageSize;

  return {
    items: rows.map((row) => ({
      ...classifyCase(row),
      communityName: row.community_name,
      provinceName: row.province_name,
      departmentName: row.department_name,
      zone: row.department_name || 'Piura',
      receiptConfirmedAt: iso(row.receipt_confirmed_at),
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      from: total === 0 ? 0 : start + 1,
      to: start + rows.length,
    },
    facets: {
      countsByStage: {
        all: countsRow?.all ?? 0,
        open: countsRow?.open ?? 0,
        transit: countsRow?.transit ?? 0,
        delivered: countsRow?.delivered ?? 0,
      },
      emergencies: [],
    },
  };
}

interface EventRawRow {
  seq: string;
  occurred_at: Date;
  event_type: string;
  entity_id: string;
  request_id: string;
  public_category: string;
  data: Record<string, unknown>;
  request_code: string;
  community_name: string | null;
  district_name: string;
  province_name: string | null;
  department_name: string | null;
  dispatch_id: string | null;
  fallback_lines: Array<{
    productId: string;
    quantity?: number;
    conforming?: number;
    damaged?: number;
    wrong?: number;
    missing?: number;
  }> | null;
}

type LineInput = {
  productId: string;
  quantity?: number;
  conforming?: number;
  damaged?: number;
  wrong?: number;
  missing?: number;
};

function formatLines(
  products: Map<string, { name: string; unit: string }>,
  lines: LineInput[],
): string {
  return lines
    .filter((line) => Number(line.quantity ?? line.conforming ?? 0) > 0)
    .map((line) => {
      const product = products.get(line.productId);
      const qty = Number(line.quantity ?? line.conforming ?? 0);
      return `${qty} ${product?.name ?? line.productId}`;
    })
    .join(', ');
}

function projectTransactionRow(
  row: EventRawRow,
  products: Map<string, { name: string; unit: string }>,
) {
  const rawData =
    row.data && typeof row.data.detail === 'object' && row.data.detail !== null
      ? (row.data.detail as Record<string, unknown>)
      : (row.data ?? {});
  const type =
    row.event_type === 'RETIRO_REGISTRADO'
      ? rawData.partial
        ? 'RETIRO_PARCIAL_CONFIRMADO'
        : 'RETIRO_COMPLETO_CONFIRMADO'
      : (DB_TO_PUBLIC_EVENT[row.event_type] ?? row.event_type);
  const meta = AUDIT_PUBLIC_MAP[type];
  if (!meta) return null;

  const eventLines: LineInput[] | undefined =
    rawData.sent && typeof rawData.sent === 'object'
      ? Object.entries(rawData.sent as Record<string, unknown>).map(([productId, quantity]) => ({
          productId,
          quantity: Number(quantity ?? 0),
        }))
      : Array.isArray(rawData.lines)
        ? (rawData.lines as LineInput[])
        : undefined;

  const lines = eventLines ?? row.fallback_lines ?? [];
  const communityName = row.community_name?.trim() || null;
  const communeName = row.district_name || 'Comunidad';
  const provinceName = row.province_name || null;
  const departmentName = row.department_name || null;
  const dispatchCode = row.dispatch_id ? publicTrackingCode('dispatch', row.dispatch_id) : null;
  const incidentKind = typeof rawData.kind === 'string' ? rawData.kind : null;
  const actionLabel =
    type === 'DISPATCH_INCIDENT' && incidentKind && INCIDENT_ACTION_LABELS[incidentKind]
      ? INCIDENT_ACTION_LABELS[incidentKind]
      : meta.label;

  let code: string | null;
  let trackCode: string | null = row.request_code;
  let origin: string | null;
  let destination: string | null;
  let units: number;
  let summary: string;
  const status = actionLabel;
  let hasDifference = false;

  if (meta.category === 'ingresos' || type === 'DEVOLUCION_FISICA_INVENTARIO') {
    const product = products.get(String(rawData.productId ?? ''));
    const qty = Math.abs(Number(rawData.quantity ?? rawData.delta ?? 0));
    units = qty;
    origin = 'Organización aliada';
    destination = communeName;
    code = dispatchCode;
    const actionWord =
      type === 'AJUSTE_INVENTARIO'
        ? Number(rawData.delta) < 0
          ? 'Reducción de'
          : 'Ajuste de'
        : type === 'DEVOLUCION_FISICA_INVENTARIO'
          ? 'Reingreso de'
          : 'Ingreso de';
    summary = product
      ? `${actionWord} ${qty} ${product.name} (${product.unit})`
      : `${actionWord} ${qty} unidades`;
    if (type === 'DEVOLUCION_FISICA_INVENTARIO') hasDifference = true;
  } else if (type === 'SOLICITUD_PRESENTADA' || type === 'SOLICITUD_CORREGIDA') {
    code = row.request_code;
    trackCode = row.request_code;
    origin = communeName;
    destination = null;
    units = lines.reduce((acc, l) => acc + Number(l.quantity ?? 0), 0);
    summary = formatLines(products, lines);
  } else if (
    [
      'PROPUESTA_APROBADA_Y_RESERVADA',
      'APORTE_ELEGIDO_Y_RESERVADO',
      'APORTE_PREPARADO',
      'RESERVA_LIBERADA',
    ].includes(type)
  ) {
    code = row.request_code;
    trackCode = row.request_code;
    origin = 'Organización aliada';
    destination = communeName;
    units = lines.reduce((acc, l) => acc + Number(l.quantity ?? 0), 0);
    summary = formatLines(products, lines);
    if (type === 'RESERVA_LIBERADA') hasDifference = true;
  } else if (
    ['RECEPCION_CONFORME', 'RECEPCION_CON_OBSERVACIONES', 'RECEPCION_PARCIAL'].includes(type)
  ) {
    code = dispatchCode;
    origin = 'Brigada voluntaria';
    destination = communeName;
    units = lines.reduce((acc, l) => acc + Number(l.conforming ?? 0), 0);
    const diff = lines.reduce(
      (acc, l) => acc + Number(l.damaged ?? 0) + Number(l.wrong ?? 0) + Number(l.missing ?? 0),
      0,
    );
    hasDifference = diff > 0 || type === 'RECEPCION_CON_OBSERVACIONES';
    const okWord = type === 'RECEPCION_PARCIAL' ? 'verificados' : 'recibidos';
    summary = lines
      .map((l) => {
        const name = products.get(l.productId)?.name ?? l.productId;
        const okQty = Number(l.conforming ?? 0);
        const issues = Number(l.damaged ?? 0) + Number(l.wrong ?? 0) + Number(l.missing ?? 0);
        if (issues > 0 && okQty > 0) {
          return `${okQty} ${name} ${okWord} · ${issues} con observaciones`;
        }
        if (issues > 0) {
          return `${issues} ${name} con observaciones`;
        }
        return `${okQty} ${name} ${okWord}`;
      })
      .join(', ');
  } else {
    code = dispatchCode;
    origin = ['ACCEPT_RETURN', 'RESOLVE_LOSS'].includes(type)
      ? 'Organización aliada'
      : 'Brigada voluntaria';
    destination = communeName;
    units = lines.reduce((acc, l) => acc + Number(l.quantity ?? 0), 0);
    summary = formatLines(products, lines);
    if (
      [
        'DISPATCH_INCIDENT',
        'REQUEST_RETURN',
        'ACCEPT_RETURN',
        'RESOLVE_LOSS',
        'RETIRO_PARCIAL_CONFIRMADO',
        'RETIRO_IMPOSIBLE',
      ].includes(type)
    ) {
      hasDifference = true;
    }
  }

  return {
    id: row.seq,
    at: iso(row.occurred_at),
    category: meta.category,
    categoryLabel: CATEGORY_LABELS[meta.category],
    type,
    actionLabel,
    code,
    trackCode,
    communityName,
    communeName,
    provinceName,
    departmentName,
    emergencyId: null,
    emergencyName: null,
    origin,
    destination,
    summary: summary || actionLabel,
    units,
    status,
    hasDifference,
  };
}

async function loadProductsMap(db: Queryable) {
  const { rows } = await db.query<{ id: string; name: string; unit: string }>(
    'SELECT id, name, unit FROM logistics.products',
  );
  return new Map(rows.map((p) => [p.id, { name: p.name, unit: p.unit }]));
}

const EVENT_JOIN_SELECT = `
  SELECT
    e.seq::text AS seq,
    e.occurred_at,
    e.event_type,
    e.entity_id,
    e.request_id,
    e.public_category,
    e.data,
    r.public_code AS request_code,
    o.name AS community_name,
    t.name AS district_name,
    p.name AS province_name,
    dep.name AS department_name,
    coalesce(d_direct.id, d_receipt.id) AS dispatch_id,
    CASE
      WHEN e.event_type IN ('SOLICITUD_PRESENTADA', 'SOLICITUD_CORREGIDA') THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), '[]'::jsonb)
        FROM logistics.request_lines l WHERE l.request_id = e.request_id AND l.quantity > 0
      )
      WHEN e.event_type IN ('APORTE_RESERVADO', 'APORTE_ELEGIDO_Y_RESERVADO', 'PROPUESTA_APROBADA_Y_RESERVADA', 'APORTE_PREPARADO', 'RESERVA_LIBERADA') THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), '[]'::jsonb)
        FROM logistics.assignment_lines l WHERE l.assignment_id = e.entity_id
      )
      WHEN e.event_type IN ('RECEPCION_CONFORME', 'RECEPCION_CON_OBSERVACIONES', 'RECEPCION_PARCIAL') THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'productId', l.product_id, 'conforming', l.conforming, 'damaged', l.damaged, 'wrong', l.wrong, 'missing', l.missing
        ) ORDER BY l.product_id), '[]'::jsonb)
        FROM logistics.receipt_lines l WHERE l.receipt_id = e.entity_id
      )
      WHEN d_direct.id IS NOT NULL THEN (
        CASE WHEN d_direct.withdrawn_at IS NOT NULL THEN (
          SELECT coalesce(jsonb_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.sent) ORDER BY l.product_id), '[]'::jsonb)
          FROM logistics.dispatch_lines l WHERE l.dispatch_id = d_direct.id AND l.sent > 0
        ) WHEN d_direct.state = 'RETIRO_IMPOSIBLE' THEN (
          SELECT coalesce(jsonb_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), '[]'::jsonb)
          FROM logistics.assignment_lines l WHERE l.assignment_id = d_direct.assignment_id AND l.quantity > 0
        ) ELSE (
          SELECT coalesce(jsonb_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity - l.released) ORDER BY l.product_id), '[]'::jsonb)
          FROM logistics.assignment_lines l WHERE l.assignment_id = d_direct.assignment_id AND l.quantity > l.released
        ) END
      )
      ELSE NULL
    END AS fallback_lines
  FROM audit.events e
  JOIN logistics.requests r ON r.id = e.request_id
  JOIN org.organizations o ON o.id = r.community_id
  JOIN territory.districts t ON t.code = o.district_code
  JOIN territory.provinces p ON p.code = t.province_code
  JOIN territory.departments dep ON dep.code = p.department_code
  LEFT JOIN logistics.dispatches d_direct ON d_direct.id = e.entity_id
  LEFT JOIN logistics.receipts x_direct ON x_direct.id = e.entity_id
  LEFT JOIN logistics.dispatches d_receipt ON d_receipt.id = x_direct.dispatch_id
`;

// Scope before counting or paging: the general free-text search only scans its newest 2,000 rows.
export async function queryPublicMovementsSql(
  db: Queryable,
  requestCode: string,
  params: { dispatch?: string; page?: number; pageSize?: number },
) {
  const {
    rows: [request],
  } = await db.query<{ id: string }>('SELECT id FROM logistics.requests WHERE public_code = $1', [
    requestCode,
  ]);
  if (!request) return null;

  let dispatchId: string | null = null;
  if (params.dispatch !== undefined) {
    const { rows } = await db.query<{ id: string }>(
      `SELECT d.id FROM logistics.dispatches d
       JOIN logistics.assignments a ON a.id = d.assignment_id
       WHERE a.request_id = $1`,
      [request.id],
    );
    const matches = rows.filter((d) => publicTrackingCode('dispatch', d.id) === params.dispatch);
    if (matches.length !== 1) return null;
    dispatchId = matches[0].id;
  }

  const scope = `${EVENT_JOIN_SELECT}
    WHERE e.request_id = $1
      AND e.public_category IS NOT NULL
      AND e.event_type = ANY($2::text[])
      AND ($3::uuid IS NULL OR coalesce(d_direct.id, d_receipt.id) = $3)`;
  const values = [request.id, PUBLIC_DB_EVENT_TYPES, dispatchId];
  const {
    rows: [{ total }],
  } = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM (${scope}) scoped`,
    values,
  );
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 10));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, params.page ?? 1));
  const offset = (page - 1) * pageSize;
  const { rows } = await db.query<EventRawRow>(
    `${scope} ORDER BY e.occurred_at DESC, e.seq DESC LIMIT $4 OFFSET $5`,
    [...values, pageSize, offset],
  );
  const products = await loadProductsMap(db);
  const items = rows
    .map((row) => projectTransactionRow(row, products))
    .filter((row) => row !== null);
  return {
    requestCode,
    dispatchCode: params.dispatch ?? null,
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      from: total ? offset + 1 : 0,
      to: offset + items.length,
    },
  };
}

export async function queryPublicTransactionsSql(
  db: Queryable,
  params: {
    page?: number;
    pageSize?: number;
    category?: string;
    q?: string;
    sort?: string;
    from?: string;
    to?: string;
    csv?: boolean;
  } = {},
) {
  const category =
    typeof params.category === 'string' &&
    ALLOWED_CATEGORIES.has(params.category) &&
    params.category !== 'all'
      ? params.category
      : null;
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 60).toLowerCase() : '';
  const orderSql =
    params.sort === 'oldest' ? 'e.occurred_at ASC, e.seq ASC' : 'e.occurred_at DESC, e.seq DESC';
  let fromDate = cleanIsoDate(params.from);
  let toDate = cleanIsoDate(params.to);
  if (fromDate && toDate && fromDate > toDate) [fromDate, toDate] = [toDate, fromDate];
  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(String(params.pageSize ?? 20), 10) || 20),
  );
  const requestedPage = Math.max(1, Number.parseInt(String(params.page ?? 1), 10) || 1);

  const products = await loadProductsMap(db);
  const { rows: facetRows } = await db.query<{ category: string; total: number }>(
    `SELECT public_category AS category, count(*)::int AS total
     FROM audit.events
     WHERE public_category IS NOT NULL
       AND request_id IS NOT NULL
       AND event_type = ANY($1::text[])
       AND ($2::date IS NULL OR occurred_at >= ($2::date::timestamp AT TIME ZONE 'America/Lima'))
       AND ($3::date IS NULL OR occurred_at < (($3::date + 1)::timestamp AT TIME ZONE 'America/Lima'))
     GROUP BY public_category`,
    [PUBLIC_DB_EVENT_TYPES, fromDate, toDate],
  );

  const countsByCategory: Record<string, number> = {
    all: 0,
    ingresos: 0,
    solicitudes: 0,
    aportes: 0,
    traslados: 0,
    entregas: 0,
    incidencias: 0,
  };
  for (const row of facetRows) {
    if (countsByCategory[row.category] !== undefined) countsByCategory[row.category] = row.total;
    countsByCategory.all += row.total;
  }

  // Fast SQL pagination when no free-text search q is supplied
  if (!q) {
    const total = category ? (countsByCategory[category] ?? 0) : countsByCategory.all;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(totalPages, requestedPage);
    const limit = params.csv ? 2000 : pageSize;
    const offset = params.csv ? 0 : (page - 1) * pageSize;

    const { rows: rawRows } = await db.query<EventRawRow>(
      `${EVENT_JOIN_SELECT}
       WHERE e.public_category IS NOT NULL
         AND e.request_id IS NOT NULL
         AND e.event_type = ANY($1::text[])
         AND ($2::text IS NULL OR e.public_category = $2)
         AND ($3::date IS NULL OR e.occurred_at >= ($3::date::timestamp AT TIME ZONE 'America/Lima'))
         AND ($4::date IS NULL OR e.occurred_at < (($4::date + 1)::timestamp AT TIME ZONE 'America/Lima'))
       ORDER BY ${orderSql}
       LIMIT $5 OFFSET $6`,
      [PUBLIC_DB_EVENT_TYPES, category, fromDate, toDate, limit, offset],
    );

    const items = rawRows
      .map((row) => projectTransactionRow(row, products))
      .filter((row): row is NonNullable<typeof row> => row !== null);

    return {
      items,
      filteredTotal: total,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        from: total === 0 ? 0 : offset + 1,
        to: offset + items.length,
      },
      facets: {
        countsByCategory,
        emergencies: [],
      },
      csvRows: params.csv ? items : [],
    };
  }

  // When q is provided, filter by category/date first and match projected public fields
  const { rows: rawRows } = await db.query<EventRawRow>(
    `${EVENT_JOIN_SELECT}
     WHERE e.public_category IS NOT NULL
       AND e.request_id IS NOT NULL
       AND e.event_type = ANY($1::text[])
       AND ($2::text IS NULL OR e.public_category = $2)
       AND ($3::date IS NULL OR e.occurred_at >= ($3::date::timestamp AT TIME ZONE 'America/Lima'))
       AND ($4::date IS NULL OR e.occurred_at < (($4::date + 1)::timestamp AT TIME ZONE 'America/Lima'))
     ORDER BY ${orderSql}
     LIMIT 2000`,
    [PUBLIC_DB_EVENT_TYPES, category, fromDate, toDate],
  );

  const filtered = rawRows
    .map((row) => projectTransactionRow(row, products))
    .filter((row): row is NonNullable<typeof row> => {
      if (!row) return false;
      const hay = [
        row.code,
        row.trackCode,
        row.communityName,
        row.communeName,
        row.provinceName,
        row.departmentName,
        row.summary,
        row.actionLabel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, requestedPage);
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  return {
    items: slice,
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
      emergencies: [],
    },
    csvRows: params.csv ? filtered.slice(0, 2000) : [],
  };
}

function formatPlaceText(raw: string | null | undefined) {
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
}

export async function queryPublicTrackingSql(db: Queryable, rawCode: string) {
  const normalized = String(rawCode ?? '')
    .trim()
    .toUpperCase();
  if (!/^(?:ALV-[A-F0-9]{32}|(?:ALV|ENV)-[A-HJ-NP-Z2-9]{6})$/.test(normalized)) return null;

  let requestId: string | null = null;
  let matchedBy: 'request' | 'dispatch' = 'request';
  let focusedDispatchCode: string | null = null;

  if (normalized.startsWith('ALV-')) {
    const { rows } = await db.query<{ id: string }>(
      'SELECT id FROM logistics.requests WHERE public_code = $1',
      [normalized],
    );
    requestId = rows[0]?.id ?? null;
    if (!requestId) {
      // Fallback for synthetic ALV-XXXXXX derived from UUID
      const { rows: allIds } = await db.query<{ id: string }>('SELECT id FROM logistics.requests');
      const match = allIds.find((row) => publicTrackingCode('request', row.id) === normalized);
      requestId = match?.id ?? null;
    }
  } else {
    const { rows: allDispatches } = await db.query<{
      id: string;
      request_id: string;
    }>(
      `SELECT d.id, a.request_id
       FROM logistics.dispatches d
       JOIN logistics.assignments a ON a.id = d.assignment_id`,
    );
    const found = allDispatches.find((d) => publicTrackingCode('dispatch', d.id) === normalized);
    if (found) {
      requestId = found.request_id;
      matchedBy = 'dispatch';
      focusedDispatchCode = publicTrackingCode('dispatch', found.id);
    }
  }

  if (!requestId) return null;

  const {
    rows: [reqRow],
  } = await db.query<{
    id: string;
    public_code: string;
    created_at: Date;
    community_name: string;
    district_name: string;
    province_name: string;
    department_name: string;
  }>(
    `SELECT
       r.id,
       r.public_code,
       r.created_at,
       o.name AS community_name,
       t.name AS district_name,
       p.name AS province_name,
       dep.name AS department_name
     FROM logistics.requests r
     JOIN org.organizations o ON o.id = r.community_id
     JOIN territory.districts t ON t.code = o.district_code
     JOIN territory.provinces p ON p.code = t.province_code
     JOIN territory.departments dep ON dep.code = p.department_code
     WHERE r.id = $1`,
    [requestId],
  );
  if (!reqRow) return null;

  const products = await loadProductsMap(db);

  const { rows: reqLines } = await db.query<{ product_id: string; quantity: number }>(
    'SELECT product_id, quantity FROM logistics.request_lines WHERE request_id = $1 AND quantity > 0 ORDER BY product_id',
    [requestId],
  );
  const { rows: assignments } = await db.query<{
    id: string;
    state: string;
    created_at: Date;
    prepared_at: Date | null;
    lines: Array<{ productId: string; effectiveQuantity: number }>;
  }>(
    `SELECT a.id, a.state, a.created_at, a.prepared_at,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id,
        'effectiveQuantity', greatest(l.quantity - l.released - coalesce(p.quantity, 0), 0)
      ) ORDER BY l.product_id)
      FROM logistics.assignment_lines l
      LEFT JOIN logistics.dispatches d ON d.assignment_id = a.id
      LEFT JOIN logistics.receipts x ON x.dispatch_id = d.id
      LEFT JOIN logistics.replacements p ON p.receipt_id = x.id AND p.product_id = l.product_id
      WHERE l.assignment_id = a.id), '[]'::jsonb) AS lines
     FROM logistics.assignments a
     WHERE a.request_id = $1
     ORDER BY a.created_at, a.id`,
    [requestId],
  );
  const { rows: dispatchesRaw } = await db.query<{
    id: string;
    assignment_id: string;
    state: string;
    created_at: Date;
    accepted_by: string | null;
    withdrawn_at: Date | null;
    arrived_at: Date | null;
    incidents_count: number;
    latest_incident_kind: string | null;
    lines: Array<{ productId: string; sent: number; returned: number; lost: number }>;
    planned_lines: Array<{ productId: string; quantity: number }>;
  }>(
    `SELECT d.id, d.assignment_id, d.state, d.created_at, d.accepted_by,
      d.withdrawn_at, d.arrived_at,
      (SELECT count(*)::int FROM audit.events e
        WHERE e.entity_id = d.id AND e.event_type IN ('INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')) AS incidents_count,
      (SELECT e.data->>'kind' FROM audit.events e
        WHERE e.entity_id = d.id AND e.event_type IN ('INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')
        ORDER BY e.seq DESC LIMIT 1) AS latest_incident_kind,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id, 'sent', l.sent, 'returned', l.returned, 'lost', l.lost
      ) ORDER BY l.product_id) FROM logistics.dispatch_lines l WHERE l.dispatch_id = d.id), '[]'::jsonb) AS lines,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id, 'quantity', l.quantity - l.released
      ) ORDER BY l.product_id) FROM logistics.assignment_lines l
        WHERE l.assignment_id = d.assignment_id AND l.quantity > l.released), '[]'::jsonb) AS planned_lines
     FROM logistics.dispatches d
     JOIN logistics.assignments a ON a.id = d.assignment_id
     WHERE a.request_id = $1
     ORDER BY d.created_at, d.id`,
    [requestId],
  );
  const { rows: receiptsRaw } = await db.query<{
    id: string;
    dispatch_id: string;
    confirmed_at: Date;
    final: boolean;
    has_evidence: boolean;
    lines: Array<{
      productId: string;
      conforming: number;
      damaged: number;
      wrong: number;
      missing: number;
    }>;
  }>(
    `SELECT x.id, x.dispatch_id, x.confirmed_at, x.final,
      EXISTS (SELECT 1 FROM logistics.evidence_files ef WHERE ef.receipt_id = x.id) AS has_evidence,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id, 'conforming', l.conforming,
        'damaged', l.damaged, 'wrong', l.wrong, 'missing', l.missing
      ) ORDER BY l.product_id) FROM logistics.receipt_lines l WHERE l.receipt_id = x.id), '[]'::jsonb) AS lines
     FROM logistics.receipts x
     JOIN logistics.dispatches d ON d.id = x.dispatch_id
     JOIN logistics.assignments a ON a.id = d.assignment_id
     WHERE a.request_id = $1
     ORDER BY x.confirmed_at, x.id`,
    [requestId],
  );
  const { rows: timelineRaw } = await db.query<EventRawRow>(
    `${EVENT_JOIN_SELECT}
     WHERE e.request_id = $1
       AND e.public_category IS NOT NULL
       AND e.event_type = ANY($2::text[])
     ORDER BY e.occurred_at DESC, e.seq DESC
     LIMIT 15`,
    [requestId, PUBLIC_DB_EVENT_TYPES],
  );

  const activeAssignments = assignments.filter(
    (a) => a.state !== 'LIBERADA' && a.state !== 'CANCELADA' && a.state !== 'CON_INCIDENCIA',
  );
  const activeDispatches = dispatchesRaw.filter(
    (x) => !['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state),
  );
  const hasClosedWithoutReceipt = dispatchesRaw.some((x) =>
    ['DEVUELTO', 'CANCELADO', 'RETIRO_IMPOSIBLE', 'CONCILIADO'].includes(x.state),
  );
  const receipts = receiptsRaw.map((r) => {
    const hasDiff = r.lines.some((l) => l.damaged + l.wrong + l.missing > 0);
    return {
      ...r,
      state: r.final ? (hasDiff ? 'CON_OBSERVACIONES' : 'CONFORME') : 'PARCIAL',
    };
  });
  const finalReceipts = receipts.filter((r) => r.final);
  const hasPartialReceipt = receipts.length > finalReceipts.length;

  const items = reqLines.map((rl) => {
    const product = products.get(rl.product_id);
    const committed = assignments.reduce(
      (acc, a) =>
        acc + (a.lines.find((l) => l.productId === rl.product_id)?.effectiveQuantity ?? 0),
      0,
    );
    const withdrawn = dispatchesRaw.reduce(
      (acc, x) =>
        acc +
        (x.withdrawn_at ? (x.lines.find((l) => l.productId === rl.product_id)?.sent ?? 0) : 0),
      0,
    );
    const confirmed = receipts.reduce(
      (acc, r) => acc + (r.lines.find((l) => l.productId === rl.product_id)?.conforming ?? 0),
      0,
    );
    const differences = receipts.reduce((acc, r) => {
      const line = r.lines.find((l) => l.productId === rl.product_id);
      return acc + (line ? line.damaged + line.wrong + line.missing : 0);
    }, 0);
    return {
      productId: rl.product_id,
      name: product?.name ?? rl.product_id,
      unit: product?.unit ?? 'unidad',
      requested: rl.quantity,
      committed,
      withdrawn,
      confirmed,
      differences,
      pending: Math.max(0, rl.quantity - confirmed),
    };
  });

  const unitsRequested = items.reduce((acc, i) => acc + i.requested, 0);
  const unitsCommitted = items.reduce((acc, i) => acc + i.committed, 0);
  const unitsWithdrawn = items.reduce((acc, i) => acc + i.withdrawn, 0);
  const unitsDelivered = items.reduce((acc, i) => acc + i.confirmed, 0);

  const hasCommitment = unitsCommitted > 0 || activeAssignments.length > 0;
  const hasPrepared =
    activeAssignments.some((a) => Boolean(a.prepared_at)) || activeDispatches.length > 0;
  const hasInTransit = activeDispatches.some(
    (x) => Boolean(x.withdrawn_at) || ['EN_TRANSITO', 'LLEGADA_REGISTRADA'].includes(x.state),
  );
  const hasArrival =
    activeDispatches.some((x) => Boolean(x.arrived_at) || x.state === 'LLEGADA_REGISTRADA') ||
    receipts.length > 0;
  const hasConfirmed = finalReceipts.length > 0 && !hasPartialReceipt;
  const hasInterrupted = activeDispatches.some((x) => x.state === 'INTERRUMPIDO');
  const hasObservations = finalReceipts.some((r) => r.state === 'CON_OBSERVACIONES');

  let stage = 1;
  let stageLabel = 'Solicitud registrada';
  let state = 'PRESENTADA';
  if (hasConfirmed && unitsDelivered >= unitsRequested) {
    stage = 5;
    stageLabel = hasObservations ? 'Entregada con observaciones' : 'Entregada y confirmada';
    state = hasObservations ? 'CON_OBSERVACIONES' : 'ENTREGADA';
  } else if (hasConfirmed) {
    stage = 5;
    stageLabel = hasObservations
      ? 'Recepción final con observaciones'
      : 'Recepción final de parte de la ayuda';
    state = hasObservations ? 'CON_OBSERVACIONES' : 'PARCIAL';
  } else if (hasPartialReceipt) {
    stage = 5;
    stageLabel = 'Recepción parcial · falta confirmación final';
    state = 'PARCIAL';
  } else if (hasInterrupted) {
    stage = 4;
    stageLabel = 'Traslado con incidencia en ruta';
    state = 'INTERRUMPIDO';
  } else if (hasArrival) {
    stage = 4;
    stageLabel = 'Llegó · falta confirmar la recepción';
    state = 'LLEGADA_REGISTRADA';
  } else if (hasInTransit) {
    stage = 4;
    stageLabel = 'En camino con brigada';
    state = 'EN_TRANSITO';
  } else if (hasPrepared) {
    stage = 3;
    stageLabel = activeDispatches.length
      ? 'Lista para recoger · brigada asignada'
      : 'Lista para recoger';
    state = 'PREPARADA';
  } else if (hasCommitment) {
    stage = 2;
    stageLabel = 'Ayuda comprometida por ONG';
    state = 'EN_ATENCION';
  } else if (hasClosedWithoutReceipt) {
    stage = 1;
    stageLabel = 'Sin confirmación de recepción';
    state = 'SIN_CONFIRMACION';
  }

  const timestamps = [
    iso(reqRow.created_at),
    ...activeAssignments.map((a) => iso(a.prepared_at ?? a.created_at)),
    ...activeDispatches.flatMap((x) => [
      x.accepted_by ? iso(x.created_at) : null,
      iso(x.withdrawn_at),
      iso(x.arrived_at),
      iso(x.created_at),
    ]),
    ...receipts.map((r) => iso(r.confirmed_at)),
  ]
    .filter((v): v is string => Boolean(v))
    .sort();

  const firstCommittedAt =
    activeAssignments
      .map((a) => iso(a.created_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const firstPreparedAt =
    activeAssignments
      .map((a) => iso(a.prepared_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const firstWithdrawnAt =
    activeDispatches
      .map((x) => iso(x.withdrawn_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const firstArrivedAt =
    activeDispatches
      .map((x) => iso(x.arrived_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const lastConfirmedAt =
    finalReceipts
      .map((r) => iso(r.confirmed_at))
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1) ??
    receipts
      .map((r) => iso(r.confirmed_at))
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1) ??
    null;

  const communeLabel = formatPlaceText(reqRow.district_name) || 'Comunidad';
  const ngosInvolved = activeAssignments.length ? ['Organización aliada'] : [];
  const brigadesInvolved = activeDispatches.length ? ['Brigada voluntaria'] : [];

  const steps = [
    {
      step: 1,
      key: 'requested',
      title: 'Solicitud registrada',
      status: 'done',
      at: iso(reqRow.created_at),
      detail: `${communeLabel} registró ${unitsRequested} unidades necesarias.`,
    },
    {
      step: 2,
      key: 'committed',
      title: 'Ayuda comprometida',
      status: hasCommitment ? 'done' : 'current',
      at: firstCommittedAt,
      detail: hasCommitment
        ? `${ngosInvolved.join(', ') || 'Organización aliada'} reservó ${unitsCommitted} de ${unitsRequested} unidades.`
        : 'Abierta para que una organización comprometa ayuda disponible.',
    },
    {
      step: 3,
      key: 'prepared',
      title: 'Lista para recoger',
      status: hasPrepared ? 'done' : hasCommitment ? 'current' : 'pending',
      at: firstPreparedAt,
      detail: hasPrepared
        ? `Preparada por ${ngosInvolved.join(', ') || 'organización aliada'}${brigadesInvolved.length ? ` · ${brigadesInvolved.join(', ')}` : ''}.`
        : 'Pendiente de empaque y confirmación de salida.',
    },
    {
      step: 4,
      key: 'transit',
      title: 'En camino con brigada',
      status:
        hasConfirmed || hasArrival
          ? 'done'
          : hasInterrupted
            ? 'alert'
            : hasInTransit || hasPrepared
              ? 'current'
              : 'pending',
      at: firstArrivedAt ?? firstWithdrawnAt,
      detail: hasInterrupted
        ? `Incidencia reportada en ruta (${brigadesInvolved.join(', ') || 'Brigada'}).`
        : hasArrival
          ? `${brigadesInvolved.join(', ') || 'Brigada'} registró llegada al punto comunitario.`
          : hasInTransit
            ? `${brigadesInvolved.join(', ') || 'Brigada'} retiró la carga y va en camino.`
            : brigadesInvolved.length
              ? `${brigadesInvolved.join(', ')} aceptó el traslado y está por retirar la carga.`
              : 'Esperando que una brigada asuma y retire la carga.',
    },
    {
      step: 5,
      key: 'confirmed',
      title: 'Confirmado por comunidad',
      status: hasConfirmed
        ? hasObservations
          ? 'alert'
          : 'done'
        : hasArrival
          ? 'current'
          : 'pending',
      at: lastConfirmedAt,
      detail: hasConfirmed
        ? `${communeLabel === 'Comunidad' ? 'La comunidad' : communeLabel} confirmó ${unitsDelivered} unidades conformes${hasObservations ? ' con observaciones registradas' : ''}.`
        : receipts.length
          ? 'La comunidad registró un conteo parcial. Falta la confirmación final.'
          : hasArrival
            ? 'La ayuda llegó al punto; pendiente de conteo y confirmación comunitaria.'
            : 'Se cerrará cuando el representante comunitario confirme lo recibido.',
    },
  ];

  const SAFE_INCIDENT_KINDS = new Set([
    'RUTA_BLOQUEADA',
    'INTERRUPCION',
    'ENTREGA_FALLIDA',
    'RETIRO_IMPOSIBLE',
  ]);
  const assignmentById = new Map(assignments.map((a) => [a.id, a]));
  const receiptByDispatch = new Map(receipts.map((r) => [r.dispatch_id, r]));
  const dispatches = dispatchesRaw.map((x) => {
    const receipt = receiptByDispatch.get(x.id);
    const assignment = assignmentById.get(x.assignment_id);
    const activeLines = x.withdrawn_at
      ? x.lines.filter((l) => l.sent > 0).map((l) => ({ productId: l.productId, quantity: l.sent }))
      : x.planned_lines;
    const incidentKind =
      x.latest_incident_kind && SAFE_INCIDENT_KINDS.has(x.latest_incident_kind)
        ? x.latest_incident_kind
        : null;
    return {
      code: publicTrackingCode('dispatch', x.id),
      state: x.state,
      stateLabel:
        receipt && receipt.final
          ? receipt.state === 'CON_OBSERVACIONES'
            ? 'Recibido con observaciones'
            : 'Recibido conforme'
          : receipt
            ? 'Conteo parcial registrado'
            : (DISPATCH_STATE_LABELS[x.state] ?? x.state),
      ngoName: 'Organización aliada',
      brigadeName: 'Brigada voluntaria',
      committedAt: iso(assignment?.created_at ?? null),
      preparedAt: iso(assignment?.prepared_at ?? null),
      acceptedAt: x.accepted_by ? iso(x.created_at) : null,
      withdrawnAt: iso(x.withdrawn_at),
      arrivedAt: iso(x.arrived_at),
      confirmedAt: receipt?.final ? iso(receipt.confirmed_at) : null,
      receiptState: receipt?.state ?? null,
      hasEvidence: Boolean(receipt?.has_evidence),
      incidentsCount: x.incidents_count,
      incidentKind,
      returnsCount: x.lines.some((l) => l.returned > 0) ? 1 : 0,
      lossesCount: x.lines.some((l) => l.lost > 0) ? 1 : 0,
      lines: activeLines.map((l) => {
        const rLine = receipt?.lines.find((rl) => rl.productId === l.productId);
        return {
          productId: l.productId,
          name: products.get(l.productId)?.name ?? l.productId,
          unit: products.get(l.productId)?.unit ?? 'unidad',
          quantity: l.quantity,
          ...(receipt
            ? {
                confirmed: rLine?.conforming ?? 0,
                differences: rLine ? rLine.damaged + rLine.wrong + rLine.missing : 0,
              }
            : {}),
        };
      }),
    };
  });

  const dispatchedAssignmentIds = new Set(dispatchesRaw.map((d) => d.assignment_id));
  const commitments = activeAssignments
    .filter((a) => !dispatchedAssignmentIds.has(a.id))
    .map((a) => ({
      id: a.id.slice(0, 8),
      state: a.state === 'PREPARADA' || a.prepared_at ? 'PREPARADA' : 'RESERVADA',
      committedAt: iso(a.created_at),
      preparedAt: iso(a.prepared_at),
      lines: a.lines
        .filter((l) => l.effectiveQuantity > 0)
        .map((l) => ({
          productId: l.productId,
          name: products.get(l.productId)?.name ?? l.productId,
          unit: products.get(l.productId)?.unit ?? 'unidad',
          quantity: l.effectiveQuantity,
        })),
    }))
    .filter((c) => c.lines.length > 0);

  const timeline = timelineRaw
    .map((row) => projectTransactionRow(row, products))
    .filter((row): row is NonNullable<typeof row> => row !== null);

  return {
    matchedBy,
    queriedCode: normalized,
    focusedDispatchCode,
    code: reqRow.public_code,
    communityName: reqRow.community_name,
    communeName: reqRow.district_name || 'Comunidad',
    provinceName: reqRow.province_name,
    departmentName: reqRow.department_name,
    zone: reqRow.department_name || 'Piura',
    emergencyId: null,
    emergencyName: null,
    emergencyState: null,
    stage,
    stageLabel,
    progressPercent: hasPartialReceipt ? 80 : Math.round((stage / 5) * 100),
    state,
    createdAt: iso(reqRow.created_at),
    updatedAt: timestamps.at(-1) ?? iso(reqRow.created_at),
    unitsRequested,
    unitsCommitted,
    unitsWithdrawn,
    unitsDelivered,
    steps,
    items,
    commitments,
    dispatches,
    timeline,
  };
}

function csvCell(value: unknown) {
  let text = String(value ?? '');
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function publicTransactionsToCsv(
  rows: Array<{
    at: string | null;
    categoryLabel: string;
    actionLabel: string;
    code: string | null;
    trackCode: string | null;
    communityName?: string | null;
    communeName?: string | null;
    provinceName?: string | null;
    departmentName?: string | null;
    summary: string;
    units: number;
  }>,
) {
  const header = [
    'Fecha y hora',
    'Categoría',
    'Movimiento',
    'Comunidad',
    'Distrito',
    'Provincia',
    'Departamento',
    'Código público',
    'Solicitud',
    'Detalle',
    'Unidades',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.at ?? '',
        row.categoryLabel,
        row.actionLabel,
        row.communityName ?? '',
        formatPlaceText(row.communeName),
        formatPlaceText(row.provinceName),
        formatPlaceText(row.departmentName),
        row.code ?? '',
        row.trackCode ?? '',
        row.summary ?? '',
        row.units ?? 0,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
