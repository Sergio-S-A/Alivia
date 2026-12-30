import { PUBLIC_CODE_REGEX } from '@alivia/contracts/public-code.mjs';
import type { Queryable } from '../../infra/database.ts';
import {
  codeKindLabel,
  formatLedgerActionSummary,
  formatLimaIsoStamp,
  isReceiptLedgerEvent,
} from './public-export.mjs';

const ALLOWED_CASE_STAGES = new Set(['all', 'open', 'transit', 'delivered']);
const ALLOWED_CATEGORIES = new Set([
  'all',
  'solicitudes',
  'aportes',
  'reservas',
  'traslados',
  'entregas',
  'incidencias',
]);

const CATEGORY_LABELS: Record<string, string> = {
  solicitudes: 'Solicitud',
  aportes: 'Reserva',
  traslados: 'Traslado',
  entregas: 'Entrega',
  incidencias: 'Incidencia',
};

const INCIDENT_ACTION_LABELS: Record<string, string> = {
  RUTA_BLOQUEADA: 'Acceso bloqueado',
  INTERRUPCION: 'Traslado detenido',
  ENTREGA_FALLIDA: 'Entrega no realizada',
  RETIRO_IMPOSIBLE: 'No se pudo recoger la ayuda',
};

const AUDIT_PUBLIC_MAP: Record<string, { category: string; label: string }> = {
  SOLICITUD_PRESENTADA: { category: 'solicitudes', label: 'Pedido registrado' },
  SOLICITUD_CORREGIDA: { category: 'solicitudes', label: 'Pedido actualizado' },
  PROPUESTA_APROBADA_Y_RESERVADA: { category: 'aportes', label: 'Ayuda reservada' },
  APORTE_ELEGIDO_Y_RESERVADO: { category: 'aportes', label: 'Ayuda reservada' },
  APORTE_PREPARADO: { category: 'aportes', label: 'Lista para recojo' },
  RESERVA_LIBERADA: { category: 'incidencias', label: 'Reserva cancelada' },
  ENTREGA_ASUMIDA: { category: 'traslados', label: 'Brigada asignada' },
  ASIGNACION_ANTERIOR_ACEPTADA: { category: 'traslados', label: 'Brigada asignada' },
  RETIRO_COMPLETO_CONFIRMADO: { category: 'traslados', label: 'Ayuda en camino' },
  RETIRO_PARCIAL_CONFIRMADO: { category: 'traslados', label: 'Salida parcial en camino' },
  RETIRO_IMPOSIBLE: { category: 'incidencias', label: 'No se pudo recoger la ayuda' },
  LLEGADA_REGISTRADA: { category: 'traslados', label: 'Llegó a la comunidad' },
  ACCEPT_HANDOFF: { category: 'traslados', label: 'Cambio de brigada en ruta' },
  RESUME_DISPATCH: { category: 'traslados', label: 'En camino nuevamente' },
  RECEPCION_CONFORME: { category: 'entregas', label: 'Recibida conforme' },
  RECEPCION_CON_OBSERVACIONES: {
    category: 'entregas',
    label: 'Con observaciones',
  },
  RECEPCION_PARCIAL: { category: 'entregas', label: 'En verificación' },
  DISPATCH_INCIDENT: { category: 'incidencias', label: 'Traslado detenido' },
  REQUEST_RETURN: { category: 'incidencias', label: 'Devolución en camino' },
  ACCEPT_RETURN: { category: 'incidencias', label: 'Ayuda devuelta al almacén' },
  RESOLVE_LOSS: { category: 'incidencias', label: 'Pérdida registrada en traslado' },
  REPOSICION_AUTORIZADA: { category: 'incidencias', label: 'Reposición solicitada' },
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
};

const PUBLIC_DB_EVENT_TYPES = [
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
  'REPOSICION_AUTORIZADA',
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
  department_code: string;
  department_name: string;
  created_at: Date;
  updated_at: Date;
  units_requested: number;
  units_committed: number;
  units_withdrawn: number;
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
  dispatch_refs: Array<{ id: string; code: string }>;
  items_summary: string;
  stage_bucket: 'open' | 'transit' | 'delivered';
}

async function resolveCode(db: Queryable, code: string) {
  if (!PUBLIC_CODE_REGEX.test(code) || (code.length !== 10 && code.length !== 36)) return code;
  const { rows } = await db.query<{ code: string }>(
    'SELECT coalesce(request_code, dispatch_code) AS code FROM logistics.public_code_aliases WHERE alias = $1',
    [code],
  );
  return rows[0]?.code ?? code;
}

function coveragePercent(received: number, requested: number) {
  return requested > 0 ? Math.min(100, Math.floor((received * 100) / requested)) : 0;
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
  WHEN units_partial_verified > 0
    OR units_partial_pending > 0
    OR units_in_attention > 0
    OR units_interrupted > 0
    OR has_partial_receipt
  THEN 'transit'
  ELSE 'open'
END`;

function buildCasesBaseCte(scopeWhereSql = '') {
  return `
WITH scoped_requests AS (
  SELECT
    r.id,
    r.public_code,
    r.community_id,
    r.created_at,
    o.name AS community_name,
    o.district_code
  FROM logistics.requests r
  JOIN org.organizations o ON o.id = r.community_id
  ${scopeWhereSql ? `WHERE ${scopeWhereSql}` : ''}
),
req_lines AS (
  SELECT rl.request_id,
    sum(rl.quantity)::int AS units_requested,
    string_agg(rl.quantity::text || ' ' || p.name, ', ' ORDER BY rl.product_id) AS items_summary
  FROM logistics.request_lines rl
  JOIN scoped_requests sr ON sr.id = rl.request_id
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
  JOIN scoped_requests sr ON sr.id = a.request_id
  GROUP BY a.request_id
),
committed_agg AS (
  SELECT al.request_id,
    coalesce(sum(greatest(al.quantity - al.released - coalesce(rep.quantity, 0), 0)), 0)::int AS units_committed
  FROM logistics.assignment_lines al
  JOIN scoped_requests sr ON sr.id = al.request_id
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
  JOIN scoped_requests sr ON sr.id = a.request_id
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
    bool_or(
      d.state IN ('DEVUELTO', 'CANCELADO', 'RETIRO_IMPOSIBLE', 'CONCILIADO')
      AND NOT EXISTS (SELECT 1 FROM logistics.receipts fx WHERE fx.dispatch_id = d.id AND fx.final)
    ) AS has_closed_without_receipt,
    max(greatest(d.created_at, coalesce(d.withdrawn_at, d.created_at), coalesce(d.arrived_at, d.created_at)))
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE')) AS last_dispatch_at,
    coalesce(
      jsonb_agg(jsonb_build_object('id', d.id, 'code', d.public_code) ORDER BY d.created_at, d.id)
      FILTER (WHERE d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE')),
      '[]'::jsonb
    ) AS dispatch_refs
  FROM logistics.dispatches d
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN scoped_requests sr ON sr.id = a.request_id
  GROUP BY a.request_id
),
receipt_line_agg AS (
  SELECT l.receipt_id,
    bool_or(l.damaged + l.wrong + l.missing > 0) AS has_diff
  FROM logistics.receipt_lines l
  JOIN logistics.receipts x ON x.id = l.receipt_id
  JOIN logistics.dispatches d ON d.id = x.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN scoped_requests sr ON sr.id = a.request_id
  GROUP BY l.receipt_id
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
  JOIN scoped_requests sr ON sr.id = a.request_id
  LEFT JOIN receipt_line_agg rla ON rla.receipt_id = x.id
  GROUP BY a.request_id
),
dispatch_prod_lines AS (
  SELECT a.request_id, d.id AS dispatch_id, d.state, dl.product_id,
    greatest(dl.sent - dl.returned - dl.lost, 0) AS qty
  FROM logistics.dispatches d
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN scoped_requests sr ON sr.id = a.request_id
  JOIN logistics.dispatch_lines dl ON dl.dispatch_id = d.id AND dl.sent > dl.returned + dl.lost
  WHERE d.withdrawn_at IS NOT NULL
    AND d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')
    AND NOT EXISTS (SELECT 1 FROM logistics.receipts fx WHERE fx.dispatch_id = d.id AND fx.final)
  UNION ALL
  SELECT a.request_id, d.id AS dispatch_id, d.state, al.product_id, (al.quantity - al.released) AS qty
  FROM logistics.dispatches d
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN scoped_requests sr ON sr.id = a.request_id
  JOIN logistics.assignment_lines al ON al.assignment_id = d.assignment_id AND al.quantity > al.released
  WHERE d.withdrawn_at IS NULL
    AND d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO')
    AND NOT EXISTS (SELECT 1 FROM logistics.receipts fx WHERE fx.dispatch_id = d.id AND fx.final)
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
  JOIN scoped_requests sr ON sr.id = a.request_id
  JOIN logistics.assignment_lines al ON al.assignment_id = a.id
  WHERE a.state NOT IN ('LIBERADA', 'CANCELADA', 'CON_INCIDENCIA')
    AND NOT EXISTS (SELECT 1 FROM logistics.dispatches d WHERE d.assignment_id = a.id)
  GROUP BY a.request_id, al.product_id
),
final_receipt_prod AS (
  SELECT a.request_id, l.product_id,
    coalesce(sum(l.conforming), 0)::int AS final_confirmed,
    coalesce(sum(
      greatest(
        (l.damaged + l.wrong + l.missing)
        - least(
            l.damaged + l.wrong + l.missing,
            coalesce(rep.quantity, 0)
            + least(l.missing, greatest(dl.returned + dl.lost - l.excluded_before, 0))
          ),
        0
      )
    ), 0)::int AS final_diff
  FROM logistics.receipt_lines l
  JOIN logistics.receipts x ON x.id = l.receipt_id AND x.final
  JOIN logistics.dispatch_lines dl ON dl.dispatch_id = l.dispatch_id AND dl.product_id = l.product_id
  JOIN logistics.dispatches d ON d.id = x.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  JOIN scoped_requests sr ON sr.id = a.request_id
  LEFT JOIN logistics.replacements rep ON rep.receipt_id = x.id AND rep.product_id = l.product_id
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
    (
      coalesce(frp.final_confirmed, 0)
      + coalesce(frp.final_diff, 0)
      + greatest(
          coalesce(dp.active_disp_qty, 0),
          coalesce(dp.partial_verified, 0) + coalesce(dp.partial_diff, 0)
        )
      + coalesce(cp.active_commit_qty, 0)
    ) AS covered
  FROM logistics.request_lines rl
  JOIN scoped_requests sr ON sr.id = rl.request_id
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
    r.community_id,
    r.community_name,
    t.name AS commune_name,
    p.name AS province_name,
    dep.code AS department_code,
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
  FROM scoped_requests r
  JOIN territory.districts t ON t.code = r.district_code
  JOIN territory.provinces p ON p.code = t.province_code
  JOIN territory.departments dep ON dep.code = p.department_code
  LEFT JOIN req_lines rl ON rl.request_id = r.id
  LEFT JOIN assign_agg aa ON aa.request_id = r.id
  LEFT JOIN committed_agg ca ON ca.request_id = r.id
  LEFT JOIN withdrawn_agg wa ON wa.request_id = r.id
  LEFT JOIN dispatch_agg da ON da.request_id = r.id
  LEFT JOIN receipt_agg ra ON ra.request_id = r.id
  LEFT JOIN coverage_agg cov ON cov.request_id = r.id
),
bucketed AS (SELECT *, ${STAGE_BUCKET_SQL} AS stage_bucket FROM case_rows)
`;
}

const CASES_BASE_CTE = buildCasesBaseCte();

function classifyCase(row: CaseRow) {
  const unitsConfirmed = Number(row.units_confirmed ?? 0);
  const unitsPartialVerified = Number(row.units_partial_verified ?? 0);
  const unitsPartialPending = Number(row.units_partial_pending ?? 0);
  const unitsInAttention = Number(row.units_in_attention ?? 0);
  const unitsDifferences = Number(row.units_differences ?? 0);
  const unitsInterrupted = Number(row.units_interrupted ?? 0);
  const unitsWaiting = Number(row.units_waiting ?? 0);
  const unitsRequested = Number(row.units_requested ?? 0);
  let stage = 1;
  let stageLabel = 'Solicitud registrada';
  let state = 'PRESENTADA';
  const hasUnresolvedObservations = unitsDifferences > 0;
  const allProductsCoveredAndFinal =
    unitsRequested > 0 &&
    unitsWaiting === 0 &&
    unitsInAttention === 0 &&
    unitsInterrupted === 0 &&
    unitsPartialPending === 0 &&
    unitsPartialVerified === 0 &&
    (unitsConfirmed > 0 || hasUnresolvedObservations);

  if (row.has_confirmed && allProductsCoveredAndFinal && !hasUnresolvedObservations) {
    stage = 5;
    stageLabel = 'Entregada y confirmada';
    state = 'ENTREGADA';
  } else if (row.has_confirmed && allProductsCoveredAndFinal && hasUnresolvedObservations) {
    stage = 5;
    stageLabel = 'Entregada con observaciones';
    state = 'CON_OBSERVACIONES';
  } else if (row.has_confirmed) {
    stage = 5;
    stageLabel = hasUnresolvedObservations
      ? 'Recepción final con observaciones'
      : 'Recepción final de parte de la ayuda';
    state = hasUnresolvedObservations ? 'CON_OBSERVACIONES' : 'PARCIAL';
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

  const dispatchCodes = (row.dispatch_refs ?? []).map((ref) => ref.code);

  return {
    code: row.code,
    dispatchCodes,
    communeName: row.commune_name || 'Comunidad',
    zone: row.department_name || 'Perú',
    emergencyId: null,
    emergencyName: null,
    stage,
    stageLabel,
    stageBucket: row.stage_bucket,
    progressPercent: coveragePercent(unitsConfirmed, unitsRequested),
    state,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    itemsSummary: row.items_summary,
    unitsRequested: Number(row.units_requested),
    unitsCommitted: Number(row.units_committed),
    unitsDelivered: unitsConfirmed,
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
  type SummaryRow = Omit<CaseRow, 'id'> & {
    id: string | null;
    requests_total: number;
    requests_open: number;
    requests_in_progress: number;
    units_under_verification: number;
    requests_attended: number;
    total_units_requested: number;
    total_units_committed: number;
    total_units_delivered: number;
    communities_reached: number;
    dispatches_active: number;
    dispatches_in_transit: number;
    deliveries_confirmed: number;
    organizations_active: number;
    brigades_active: number;
    transactions_total: number;
    last_tx_at: Date | null;
    last_case_at: Date | null;
  };
  const { rows } = await db.query<SummaryRow>(
    `${CASES_BASE_CTE},
    summary AS (
      SELECT
        count(*)::int AS requests_total,
        count(*) FILTER (WHERE stage_bucket='open')::int AS requests_open,
        count(*) FILTER (WHERE stage_bucket='transit')::int AS requests_in_progress,
        count(*) FILTER (WHERE stage_bucket='delivered')::int AS requests_attended,
        coalesce(sum(units_partial_verified),0)::int AS units_under_verification,
        coalesce(sum(units_requested), 0)::int AS total_units_requested,
        coalesce(sum(units_committed), 0)::int AS total_units_committed,
        coalesce(sum(units_confirmed), 0)::int AS total_units_delivered,
        count(DISTINCT community_id) FILTER (WHERE units_confirmed > 0)::int AS communities_reached,
        (SELECT count(*)::int FROM logistics.dispatches d
          WHERE d.state IN ('AUTORIZADO', 'EN_TRANSITO', 'LLEGADA_REGISTRADA', 'INTERRUMPIDO')
            AND NOT EXISTS (SELECT 1 FROM logistics.receipts x WHERE x.dispatch_id = d.id AND x.final)) AS dispatches_active,
        (SELECT count(*)::int FROM logistics.dispatches WHERE state = 'EN_TRANSITO') AS dispatches_in_transit,
        (SELECT count(*)::int FROM logistics.receipts WHERE final) AS deliveries_confirmed,
        (SELECT count(*)::int FROM org.organizations WHERE active AND kind = 'ONG') AS organizations_active,
        (SELECT count(*)::int FROM org.organizations WHERE active AND kind = 'BRI') AS brigades_active,
        max(updated_at) AS last_case_at
      FROM bucketed
    ),
    movement_summary AS (
      SELECT count(*)::int AS transactions_total, max(e.occurred_at) AS last_tx_at
      FROM audit.events e
      WHERE e.public_category IS NOT NULL
        AND e.request_id IS NOT NULL
        AND e.event_type = ANY($1::text[])
    ),
    recent AS (SELECT * FROM bucketed ORDER BY updated_at DESC, id ASC LIMIT 12)
    SELECT s.*, m.*, r.*
    FROM summary s CROSS JOIN movement_summary m
    LEFT JOIN recent r ON true
    ORDER BY r.updated_at DESC, r.id ASC`,
    [PUBLIC_DB_EVENT_TYPES],
  );

  const [totalsRow] = rows;
  const recentCases = rows
    .filter((row): row is SummaryRow & CaseRow => row.id !== null)
    .map(classifyCase);
  return {
    updatedAt:
      iso(totalsRow?.last_tx_at) ?? iso(totalsRow?.last_case_at) ?? new Date().toISOString(),
    totals: {
      emergenciesActive: 0,
      requestsTotal: totalsRow?.requests_total ?? 0,
      requestsOpen: totalsRow?.requests_open ?? 0,
      requestsInProgress: totalsRow?.requests_in_progress ?? 0,
      unitsUnderVerification: totalsRow?.units_under_verification ?? 0,
      requestsAttended: totalsRow?.requests_attended ?? 0,
      dispatchesActive: totalsRow?.dispatches_active ?? 0,
      dispatchesInTransit: totalsRow?.dispatches_in_transit ?? 0,
      deliveriesConfirmed: totalsRow?.deliveries_confirmed ?? 0,
      unitsRequested: totalsRow?.total_units_requested ?? 0,
      unitsCommitted: totalsRow?.total_units_committed ?? 0,
      unitsDelivered: totalsRow?.total_units_delivered ?? 0,
      communitiesReached: totalsRow?.communities_reached ?? 0,
      organizationsActive: totalsRow?.organizations_active ?? 0,
      brigadesActive: totalsRow?.brigades_active ?? 0,
      transactionsTotal: totalsRow?.transactions_total ?? 0,
    },
    emergencies: [],
    recentCases,
  };
}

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
    department?: string;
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
  const department =
    typeof params.department === 'string' && /^(?:0[1-9]|1[0-9]|2[0-5])$/.test(params.department)
      ? params.department
      : null;
  const term = typeof params.q === 'string' ? params.q.trim().slice(0, 60) : '';
  const q = PUBLIC_CODE_REGEX.test(term)
    ? (await resolveCode(db, term.toUpperCase())).toLowerCase()
    : term.toLowerCase();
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

  const pattern = q ? `%${q.replace(/[%_\\]/g, '\\$&')}%` : null;
  type PageRow = Omit<CaseRow, 'id'> & {
    id: string | null;
    total_count: number;
    all_count: number;
    open_count: number;
    transit_count: number;
    delivered_count: number;
    receipt_confirmed_at: Date | null;
  };
  const scopedCasesCte = buildCasesBaseCte(
    `($5::date IS NULL OR r.created_at >= ($5::date::timestamp AT TIME ZONE 'America/Lima'))
     AND ($6::date IS NULL OR r.created_at < (($6::date + 1)::timestamp AT TIME ZONE 'America/Lima'))
     AND ($7::text IS NULL OR left(o.district_code, 2) = $7)`,
  );
  const { rows } = await db.query<PageRow>(
    `${scopedCasesCte},
    global_counts AS (
      SELECT count(*)::int AS all_count,
        count(*) FILTER (WHERE stage_bucket = 'open')::int AS open_count,
        count(*) FILTER (WHERE stage_bucket = 'transit')::int AS transit_count,
        count(*) FILTER (WHERE stage_bucket = 'delivered')::int AS delivered_count
      FROM bucketed
    ),
    filtered AS (
      SELECT *
      FROM bucketed
      WHERE ($1::text IS NULL OR stage_bucket = $1)
        AND (
          $2::text IS NULL
          OR lower(code) LIKE $2 ESCAPE '\\'
          OR lower(community_name) LIKE $2 ESCAPE '\\'
          OR lower(commune_name) LIKE $2 ESCAPE '\\'
          OR lower(province_name) LIKE $2 ESCAPE '\\'
          OR lower(department_name) LIKE $2 ESCAPE '\\'
          OR lower(items_summary) LIKE $2 ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM logistics.dispatches d
            JOIN logistics.assignments a ON a.id = d.assignment_id
            WHERE a.request_id = bucketed.id
              AND d.state NOT IN ('CANCELADO', 'RETIRO_IMPOSIBLE')
              AND lower(d.public_code) LIKE $2 ESCAPE '\\'
          )
        )
    ),
    counted AS (SELECT count(*)::int AS total_count FROM filtered),
    bounds AS (
      SELECT total_count,
        least(greatest(1, ceil(total_count::numeric / $3)::int), $4) AS effective_page
      FROM counted
    ),
    selected AS (
      SELECT f.*
      FROM filtered f
      ORDER BY ${orderSql.inner}
      LIMIT $3 OFFSET (SELECT (effective_page - 1) * $3 FROM bounds)
    ),
    -- A final receipt covers one shipment, not necessarily the whole request.
    fully_received AS (
      SELECT s.id, max(x.confirmed_at) AS confirmed_at
      FROM selected s
      JOIN logistics.assignments a ON a.request_id = s.id
      JOIN logistics.dispatches d ON d.assignment_id = a.id
      JOIN logistics.receipts x ON x.dispatch_id = d.id AND x.final IS TRUE
      WHERE s.stage_bucket = 'delivered'
        AND NOT EXISTS (
          SELECT 1 FROM logistics.request_balances b
          WHERE b.request_id = s.id AND b.quantity > b.received
        )
        AND NOT EXISTS (
          SELECT 1 FROM logistics.assignments a2
          LEFT JOIN logistics.dispatches d2 ON d2.assignment_id = a2.id
          LEFT JOIN logistics.receipts x2 ON x2.dispatch_id = d2.id
          WHERE a2.request_id = s.id
            AND a2.state NOT IN ('LIBERADA', 'CANCELADA', 'CON_INCIDENCIA')
            AND (d2.id IS NULL OR x2.final IS NOT TRUE)
        )
      GROUP BY s.id
      HAVING bool_and(d.arrived_at IS NOT NULL AND x.confirmed_at >= d.arrived_at)
    )
    SELECT s.*, b.total_count, g.*, r.confirmed_at AS receipt_confirmed_at
    FROM global_counts g CROSS JOIN bounds b
    LEFT JOIN selected s ON true
    LEFT JOIN fully_received r ON r.id = s.id AND NOT EXISTS (
      SELECT 1 FROM logistics.request_revisions rev
      WHERE rev.request_id = s.id AND rev.changed_at > r.confirmed_at
    )
    ORDER BY ${orderSql.outer}`,
    [stage, pattern, pageSize, requestedPage, fromDate, toDate, department],
  );

  const [counts] = rows;
  const results = rows.filter((row): row is PageRow & CaseRow => row.id !== null);
  const total = counts?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, requestedPage);
  const start = (page - 1) * pageSize;

  return {
    items: results.map((row) => ({
      ...classifyCase(row),
      communityName: row.community_name,
      provinceName: row.province_name,
      departmentName: row.department_name,
      zone: row.department_name || 'Perú',
      receiptConfirmedAt: iso(row.receipt_confirmed_at),
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      from: total === 0 ? 0 : start + 1,
      to: start + results.length,
    },
    facets: {
      countsByStage: {
        all: counts?.all_count ?? 0,
        open: counts?.open_count ?? 0,
        transit: counts?.transit_count ?? 0,
        delivered: counts?.delivered_count ?? 0,
      },
      emergencies: [],
    },
  };
}

interface ProductLedgerRawRow {
  seq: string;
  occurred_at: Date;
  event_type: string;
  public_category: string;
  partial: boolean;
  incident_kind: string | null;
  request_code: string;
  community_name: string | null;
  district_name: string;
  province_name: string | null;
  department_code: string | null;
  department_name: string | null;
  dispatch_code: string | null;
  product_id: string | null;
  product_name: string | null;
  product_unit: string | null;
  line_quantity: number | null;
  line_expected: number | null;
  line_conforming: number | null;
  line_damaged: number | null;
  line_wrong: number | null;
  line_missing: number | null;
}

function buildProductLedgerCte(baseWhereSql: string) {
  return `
    WITH base_events AS (
      SELECT
        e.seq,
        e.occurred_at,
        e.event_type,
        e.entity_id,
        e.request_id,
        CASE
          WHEN e.event_type = 'RETIRO_IMPOSIBLE' THEN 'incidencias'
          ELSE e.public_category
        END AS effective_category,
        CASE
          WHEN jsonb_typeof(e.data->'detail') = 'object' THEN e.data->'detail'
          ELSE e.data
        END AS raw_data,
        r.public_code AS request_code,
        o.name AS community_name,
        t.name AS district_name,
        p.name AS province_name,
        dep.code AS department_code,
        dep.name AS department_name,
        coalesce(d_direct.id, d_receipt.id, d_assign.id) AS dispatch_id,
        coalesce(d_direct.public_code, d_receipt.public_code, d_assign.public_code) AS dispatch_code,
        d_direct.assignment_id AS direct_assignment_id,
        d_direct.withdrawn_at AS direct_withdrawn_at,
        d_receipt.id AS receipt_dispatch_id
      FROM audit.events e
      JOIN logistics.requests r ON r.id = e.request_id
      JOIN org.organizations o ON o.id = r.community_id
      JOIN territory.districts t ON t.code = o.district_code
      JOIN territory.provinces p ON p.code = t.province_code
      JOIN territory.departments dep ON dep.code = p.department_code
      LEFT JOIN logistics.dispatches d_direct ON d_direct.id = e.entity_id
      LEFT JOIN logistics.receipts x_direct ON x_direct.id = e.entity_id
      LEFT JOIN logistics.dispatches d_receipt ON d_receipt.id = x_direct.dispatch_id
      LEFT JOIN logistics.dispatches d_assign
        ON d_assign.assignment_id = e.entity_id AND e.event_type = 'RESERVA_LIBERADA'
      WHERE ${baseWhereSql}
    ),
    event_lines AS (
      SELECT
        be.*,
        CASE
          WHEN be.event_type = 'RETIRO_REGISTRADO' AND jsonb_typeof(be.raw_data->'sent') = 'object' THEN (
            SELECT coalesce(array_agg(jsonb_build_object(
              'productId', coalesce(al.product_id, kv.key),
              'quantity', coalesce((kv.value)::int, 0),
              'expected', coalesce(al.quantity, (kv.value)::int)
            ) ORDER BY coalesce(al.product_id, kv.key)), ARRAY[]::jsonb[])
            FROM jsonb_each_text(be.raw_data->'sent') kv
            FULL OUTER JOIN (
              SELECT product_id, quantity FROM logistics.assignment_lines
              WHERE assignment_id = be.direct_assignment_id AND quantity > 0
            ) al ON al.product_id = kv.key
            WHERE coalesce((kv.value)::int, 0) > 0
              OR (coalesce((be.raw_data->>'partial')::boolean, false) AND coalesce(al.quantity, 0) > 0)
          )
          WHEN be.event_type IN ('RECEPCION_CONFORME', 'RECEPCION_CON_OBSERVACIONES') THEN (
            CASE
              WHEN EXISTS (
                SELECT 1 FROM logistics.receipt_lines l
                WHERE l.receipt_id = be.entity_id
                  AND (l.conforming + l.damaged + l.wrong + l.missing) > 0
              ) THEN (
                SELECT coalesce(array_agg(jsonb_build_object(
                  'productId', l.product_id,
                  'conforming', l.conforming,
                  'damaged', l.damaged,
                  'wrong', l.wrong,
                  'missing', l.missing,
                  'expected', greatest(dl.sent - l.excluded_before, 0)
                ) ORDER BY l.product_id), ARRAY[]::jsonb[])
                FROM logistics.receipt_lines l
                LEFT JOIN logistics.dispatch_lines dl
                  ON dl.dispatch_id = l.dispatch_id AND dl.product_id = l.product_id
                WHERE l.receipt_id = be.entity_id
                  AND (l.conforming + l.damaged + l.wrong + l.missing) > 0
              )
              WHEN jsonb_typeof(be.raw_data->'lines') = 'array' AND jsonb_array_length(be.raw_data->'lines') > 0 THEN (
                SELECT coalesce(array_agg(jsonb_build_object(
                  'productId', el->>'productId',
                  'conforming', coalesce((el->>'conforming')::int, 0),
                  'damaged', coalesce((el->>'damaged')::int, 0),
                  'wrong', coalesce((el->>'wrong')::int, 0),
                  'missing', coalesce((el->>'missing')::int, 0),
                  'expected', greatest(dl.sent - coalesce(rl.excluded_before, 0), 0)
                ) ORDER BY el->>'productId'), ARRAY[]::jsonb[])
                FROM jsonb_array_elements(be.raw_data->'lines') el
                LEFT JOIN logistics.dispatch_lines dl
                  ON dl.dispatch_id = be.receipt_dispatch_id AND dl.product_id = el->>'productId'
                LEFT JOIN logistics.receipt_lines rl
                  ON rl.receipt_id = be.entity_id AND rl.product_id = el->>'productId'
                WHERE coalesce((el->>'conforming')::int, 0)
                  + coalesce((el->>'damaged')::int, 0)
                  + coalesce((el->>'wrong')::int, 0)
                  + coalesce((el->>'missing')::int, 0) > 0
              )
              ELSE ARRAY[]::jsonb[]
            END
          )
          WHEN be.event_type = 'RECEPCION_PARCIAL' THEN (
            CASE
              WHEN jsonb_typeof(be.raw_data->'lines') = 'array' AND jsonb_array_length(be.raw_data->'lines') > 0 THEN (
                SELECT coalesce(array_agg(jsonb_build_object(
                  'productId', el->>'productId',
                  'conforming', coalesce((el->>'conforming')::int, 0),
                  'damaged', coalesce((el->>'damaged')::int, 0),
                  'wrong', coalesce((el->>'wrong')::int, 0),
                  'missing', coalesce((el->>'missing')::int, 0),
                  'expected', greatest(dl.sent - coalesce(rl.excluded_before, 0), 0)
                ) ORDER BY el->>'productId'), ARRAY[]::jsonb[])
                FROM jsonb_array_elements(be.raw_data->'lines') el
                LEFT JOIN logistics.dispatch_lines dl
                  ON dl.dispatch_id = be.receipt_dispatch_id AND dl.product_id = el->>'productId'
                LEFT JOIN logistics.receipt_lines rl
                  ON rl.receipt_id = be.entity_id AND rl.product_id = el->>'productId'
                WHERE coalesce((el->>'conforming')::int, 0)
                  + coalesce((el->>'damaged')::int, 0)
                  + coalesce((el->>'wrong')::int, 0)
                  + coalesce((el->>'missing')::int, 0) > 0
              )
              ELSE (
                SELECT coalesce(array_agg(jsonb_build_object(
                  'productId', l.product_id,
                  'conforming', l.conforming,
                  'damaged', l.damaged,
                  'wrong', l.wrong,
                  'missing', l.missing,
                  'expected', greatest(dl.sent - l.excluded_before, 0)
                ) ORDER BY l.product_id), ARRAY[]::jsonb[])
                FROM logistics.receipt_lines l
                LEFT JOIN logistics.dispatch_lines dl
                  ON dl.dispatch_id = l.dispatch_id AND dl.product_id = l.product_id
                WHERE l.receipt_id = be.entity_id
                  AND (l.conforming + l.damaged + l.wrong + l.missing) > 0
              )
            END
          )
          WHEN jsonb_typeof(be.raw_data->'lines') = 'array' AND jsonb_array_length(be.raw_data->'lines') > 0 THEN (
            SELECT coalesce(array_agg(jsonb_build_object(
              'productId', el->>'productId',
              'quantity', coalesce((el->>'quantity')::int, 0)
            ) ORDER BY el->>'productId'), ARRAY[]::jsonb[])
            FROM jsonb_array_elements(be.raw_data->'lines') el
            WHERE coalesce((el->>'quantity')::int, 0) > 0
          )
          WHEN be.event_type = 'SOLICITUD_CORREGIDA' THEN (
            CASE
              WHEN (be.raw_data->>'version') ~ '^[0-9]+$'
                AND EXISTS (
                  SELECT 1 FROM logistics.request_revision_lines rrl
                  WHERE rrl.request_id = be.request_id AND rrl.version = (be.raw_data->>'version')::int
                ) THEN (
                SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), ARRAY[]::jsonb[])
                FROM logistics.request_revision_lines l
                WHERE l.request_id = be.request_id AND l.version = (be.raw_data->>'version')::int AND l.quantity > 0
              )
              ELSE (
                SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), ARRAY[]::jsonb[])
                FROM logistics.request_lines l
                WHERE l.request_id = be.request_id AND l.quantity > 0
              )
            END
          )
          WHEN be.event_type = 'SOLICITUD_PRESENTADA' THEN (
            SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), ARRAY[]::jsonb[])
            FROM logistics.request_lines l WHERE l.request_id = be.request_id AND l.quantity > 0
          )
          WHEN be.event_type IN ('DEVOLUCION_CONFIRMADA', 'ACCEPT_RETURN') THEN (
            CASE
              WHEN (be.raw_data->>'returnId') ~ '^[0-9a-fA-F-]{36}$' THEN (
                SELECT coalesce(array_agg(jsonb_build_object('productId', rl.product_id, 'quantity', rl.quantity) ORDER BY rl.product_id), ARRAY[]::jsonb[])
                FROM logistics.return_lines rl
                WHERE rl.return_id = (be.raw_data->>'returnId')::uuid AND rl.quantity > 0
              )
              ELSE (
                SELECT coalesce(array_agg(jsonb_build_object('productId', dl.product_id, 'quantity', dl.returned) ORDER BY dl.product_id), ARRAY[]::jsonb[])
                FROM logistics.dispatch_lines dl
                WHERE dl.dispatch_id = be.dispatch_id AND dl.returned > 0
              )
            END
          )
          WHEN be.event_type = 'REPOSICION_AUTORIZADA' THEN (
            SELECT coalesce(array_agg(jsonb_build_object('productId', rep.product_id, 'quantity', rep.quantity) ORDER BY rep.product_id), ARRAY[]::jsonb[])
            FROM logistics.replacements rep
            WHERE rep.receipt_id = be.entity_id AND rep.quantity > 0
          )
          WHEN be.event_type IN ('APORTE_RESERVADO', 'APORTE_ELEGIDO_Y_RESERVADO', 'PROPUESTA_APROBADA_Y_RESERVADA', 'APORTE_PREPARADO', 'RESERVA_LIBERADA') THEN (
            SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), ARRAY[]::jsonb[])
            FROM logistics.assignment_lines l WHERE l.assignment_id = be.entity_id AND l.quantity > 0
          )
          WHEN be.event_type IN ('TRASLADO_ASUMIDO', 'ENTREGA_ASUMIDA', 'ASIGNACION_ANTERIOR_ACEPTADA', 'RETIRO_IMPOSIBLE') AND be.direct_assignment_id IS NOT NULL THEN (
            SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), ARRAY[]::jsonb[])
            FROM logistics.assignment_lines l WHERE l.assignment_id = be.direct_assignment_id AND l.quantity > 0
          )
          WHEN be.dispatch_id IS NOT NULL THEN (
            CASE WHEN be.direct_withdrawn_at IS NOT NULL THEN (
              SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.sent) ORDER BY l.product_id), ARRAY[]::jsonb[])
              FROM logistics.dispatch_lines l WHERE l.dispatch_id = be.dispatch_id AND l.sent > 0
            ) ELSE (
              SELECT coalesce(array_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity) ORDER BY l.product_id), ARRAY[]::jsonb[])
              FROM logistics.assignment_lines l WHERE l.assignment_id = be.direct_assignment_id AND l.quantity > 0
            ) END
          )
          ELSE ARRAY[]::jsonb[]
        END AS product_lines
      FROM base_events be
    ),
    product_rows AS (
      SELECT
        el.seq::text AS seq,
        el.occurred_at,
        el.event_type,
        el.effective_category AS public_category,
        CASE WHEN el.event_type = 'RETIRO_REGISTRADO'
          THEN coalesce((el.raw_data->>'partial')::boolean, false) ELSE false END AS partial,
        CASE WHEN el.event_type IN ('INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')
          THEN el.raw_data->>'kind' END AS incident_kind,
        el.request_code,
        el.community_name,
        el.district_name,
        el.province_name,
        el.department_code,
        el.department_name,
        el.dispatch_code,
        ln.item->>'productId' AS product_id,
        coalesce(prod.name, ln.item->>'productId') AS product_name,
        prod.unit AS product_unit,
        (ln.item->>'quantity')::int AS line_quantity,
        (ln.item->>'expected')::int AS line_expected,
        (ln.item->>'conforming')::int AS line_conforming,
        (ln.item->>'damaged')::int AS line_damaged,
        (ln.item->>'wrong')::int AS line_wrong,
        (ln.item->>'missing')::int AS line_missing
      FROM event_lines el
      -- LEFT JOIN preserves one row even when the event has no product lines.
      LEFT JOIN LATERAL unnest(el.product_lines) AS ln(item) ON true
      LEFT JOIN logistics.products prod ON prod.id = ln.item->>'productId'
    )`;
}

function projectLedgerRow(row: ProductLedgerRawRow) {
  const type =
    row.event_type === 'RETIRO_REGISTRADO'
      ? row.partial
        ? 'RETIRO_PARCIAL_CONFIRMADO'
        : 'RETIRO_COMPLETO_CONFIRMADO'
      : (DB_TO_PUBLIC_EVENT[row.event_type] ?? row.event_type);
  const meta = AUDIT_PUBLIC_MAP[type];
  if (!meta) return null;

  const communityName = row.community_name?.trim() || null;
  const communeName = row.district_name || 'Comunidad';
  const provinceName = row.province_name || null;
  const departmentName = row.department_name || null;
  const dispatchCode = row.dispatch_code || null;
  const incidentKind = row.incident_kind;
  const actionLabel =
    type === 'DISPATCH_INCIDENT' && incidentKind && INCIDENT_ACTION_LABELS[incidentKind]
      ? INCIDENT_ACTION_LABELS[incidentKind]
      : type === 'RECEPCION_CON_OBSERVACIONES' &&
          Number(row.line_damaged ?? 0) +
            Number(row.line_wrong ?? 0) +
            Number(row.line_missing ?? 0) ===
            0
        ? AUDIT_PUBLIC_MAP.RECEPCION_CONFORME.label
        : meta.label;

  const productName = row.product_name || null;
  const productUnit = row.product_unit || null;
  let code: string | null;
  const trackCode: string | null = row.request_code;
  let origin: string | null;
  let destination: string | null;
  let quantity = Number(row.line_quantity ?? 0);
  let expectedQuantity: number | null =
    row.line_expected !== null && row.line_expected !== undefined
      ? Number(row.line_expected)
      : null;
  let observations = 0;
  let releasedQuantity = 0;
  let summary: string;
  let hasDifference = false;

  if (type === 'SOLICITUD_PRESENTADA' || type === 'SOLICITUD_CORREGIDA') {
    code = row.request_code;
    origin = communeName;
    destination = null;
    summary = productName ? `${quantity} ${productName}` : actionLabel;
  } else if (
    [
      'PROPUESTA_APROBADA_Y_RESERVADA',
      'APORTE_ELEGIDO_Y_RESERVADO',
      'APORTE_PREPARADO',
      'RESERVA_LIBERADA',
    ].includes(type)
  ) {
    code = row.request_code;
    origin = 'Organización aliada';
    destination = communeName;
    summary = !productName
      ? actionLabel
      : type === 'RESERVA_LIBERADA'
        ? `${quantity} ${productName} vuelven a faltar`
        : `${quantity} ${productName}`;
    if (type === 'RESERVA_LIBERADA') hasDifference = true;
  } else if (
    ['RECEPCION_CONFORME', 'RECEPCION_CON_OBSERVACIONES', 'RECEPCION_PARCIAL'].includes(type)
  ) {
    code = dispatchCode;
    origin = 'Brigada voluntaria';
    destination = communeName;
    const okQty = Number(row.line_conforming ?? 0);
    observations =
      Number(row.line_damaged ?? 0) + Number(row.line_wrong ?? 0) + Number(row.line_missing ?? 0);
    quantity = okQty;
    hasDifference = observations > 0;
    if (!productName) {
      summary = actionLabel;
    } else if (type === 'RECEPCION_PARCIAL') {
      const verifiedPart =
        expectedQuantity && expectedQuantity > 0
          ? `${okQty} de ${expectedQuantity} ${productName} verificados`
          : `${okQty} ${productName} verificados`;
      summary =
        observations > 0 ? `${verifiedPart} · ${observations} con observaciones` : verifiedPart;
    } else if (observations > 0) {
      summary = `${okQty} ${productName} recibidos · ${observations} con observaciones`;
    } else {
      summary = `${okQty} ${productName} recibidos`;
    }
  } else if (type === 'RETIRO_PARCIAL_CONFIRMADO') {
    code = dispatchCode;
    origin = 'Brigada voluntaria';
    destination = communeName;
    releasedQuantity = expectedQuantity !== null ? Math.max(0, expectedQuantity - quantity) : 0;
    hasDifference = releasedQuantity > 0;
    if (!productName) {
      summary = actionLabel;
    } else if (releasedQuantity > 0 && quantity > 0) {
      summary = `${quantity} de ${expectedQuantity} ${productName} en camino · ${releasedQuantity} vuelven a faltar`;
    } else if (releasedQuantity > 0) {
      summary = `0 de ${expectedQuantity} ${productName} retirados · ${releasedQuantity} vuelven a faltar`;
    } else {
      summary = `${quantity} ${productName} en camino`;
    }
  } else {
    code = dispatchCode;
    origin = ['ACCEPT_RETURN', 'RESOLVE_LOSS'].includes(type)
      ? 'Organización aliada'
      : type === 'REPOSICION_AUTORIZADA'
        ? communeName
        : 'Brigada voluntaria';
    destination = communeName;
    expectedQuantity = null;
    summary = !productName
      ? actionLabel
      : type === 'ACCEPT_RETURN'
        ? `${quantity} ${productName} devueltos`
        : type === 'RESOLVE_LOSS'
          ? `${quantity} ${productName} perdidos`
          : `${quantity} ${productName}`;
    if (
      [
        'DISPATCH_INCIDENT',
        'REQUEST_RETURN',
        'ACCEPT_RETURN',
        'RESOLVE_LOSS',
        'RETIRO_IMPOSIBLE',
        'REPOSICION_AUTORIZADA',
      ].includes(type)
    ) {
      hasDifference = true;
    }
  }

  return {
    id: row.product_id ? `${row.seq}:${row.product_id}` : row.seq,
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
    productName,
    productUnit,
    quantity,
    expectedQuantity,
    observations,
    releasedQuantity,
    emergencyId: null,
    emergencyName: null,
    origin,
    destination,
    summary,
    units: quantity,
    status: actionLabel,
    hasDifference,
  };
}

function matchingActionFilters(q: string) {
  const dbTypes = new Set<string>();
  const incidentKinds = new Set<string>();
  let matchFullWithdraw = false;
  let matchPartialWithdraw = false;
  let matchDefaultIncident = false;
  let matchObservedDelivery = false;
  let matchConfirmedDelivery = false;
  if (!q) {
    return {
      dbTypes: [] as string[],
      incidentKinds: [] as string[],
      matchFullWithdraw,
      matchPartialWithdraw,
      matchDefaultIncident,
      matchObservedDelivery,
      matchConfirmedDelivery,
    };
  }
  for (const [kind, label] of Object.entries(INCIDENT_ACTION_LABELS)) {
    if (label.toLowerCase().includes(q)) incidentKinds.add(kind);
  }
  if (AUDIT_PUBLIC_MAP.DISPATCH_INCIDENT.label.toLowerCase().includes(q)) {
    matchDefaultIncident = true;
  }
  if (AUDIT_PUBLIC_MAP.RETIRO_COMPLETO_CONFIRMADO.label.toLowerCase().includes(q)) {
    matchFullWithdraw = true;
  }
  if (AUDIT_PUBLIC_MAP.RETIRO_PARCIAL_CONFIRMADO.label.toLowerCase().includes(q)) {
    matchPartialWithdraw = true;
  }
  if (AUDIT_PUBLIC_MAP.RECEPCION_CON_OBSERVACIONES.label.toLowerCase().includes(q)) {
    matchObservedDelivery = true;
  }
  if (AUDIT_PUBLIC_MAP.RECEPCION_CONFORME.label.toLowerCase().includes(q)) {
    matchConfirmedDelivery = true;
  }
  for (const dbType of PUBLIC_DB_EVENT_TYPES) {
    if (
      dbType === 'RETIRO_REGISTRADO' ||
      dbType === 'INCIDENCIA_REGISTRADA' ||
      dbType === 'DISPATCH_INCIDENT' ||
      dbType === 'RECEPCION_CON_OBSERVACIONES'
    ) {
      continue;
    }
    const pubType = DB_TO_PUBLIC_EVENT[dbType] ?? dbType;
    const meta = AUDIT_PUBLIC_MAP[pubType];
    if (meta && meta.label.toLowerCase().includes(q)) dbTypes.add(dbType);
  }
  return {
    dbTypes: [...dbTypes],
    incidentKinds: [...incidentKinds],
    matchFullWithdraw,
    matchPartialWithdraw,
    matchDefaultIncident,
    matchObservedDelivery,
    matchConfirmedDelivery,
  };
}

const recentLedgerOrder =
  'occurred_at DESC, seq::bigint DESC, product_name ASC NULLS LAST, product_id ASC NULLS LAST';

// Expand each event just once. Matching controls the page, not the date-scoped facets.
async function ledgerPage(
  db: Queryable,
  cte: string,
  values: unknown[],
  pageSize: number,
  requestedPage: number,
  orderSql: string,
  matchSql?: string,
) {
  type PageRow = Omit<ProductLedgerRawRow, 'seq'> & {
    seq: string | null;
    total: number;
    facets: Record<string, number> | null;
  };
  const limit = '$' + (values.length + 1);
  const pageNumber = '$' + (values.length + 2);
  const facets = matchSql
    ? `(SELECT jsonb_object_agg(public_category, amount) FROM (
          SELECT public_category, count(*)::int AS amount FROM eligible GROUP BY public_category
        ) categories)`
    : 'NULL::jsonb';
  const { rows } = await db.query<PageRow>(
    `${cte},
    eligible AS (SELECT pr.*, (${matchSql ?? 'true'}) AS matched FROM product_rows pr),
    counts AS (
      SELECT count(*) FILTER (WHERE matched)::int AS total, ${facets} AS facets
      FROM eligible
    ),
    selected AS (
      SELECT * FROM eligible WHERE matched ORDER BY ${orderSql}
      LIMIT ${limit}::int
      OFFSET (SELECT least(${pageNumber}::int - 1, (greatest(total, 1) - 1) / ${limit}::int) * ${limit}::int FROM counts)
    )
    SELECT s.*, c.* FROM counts c LEFT JOIN selected s ON true
    ORDER BY ${orderSql}`,
    [...values, pageSize, requestedPage],
  );
  return {
    total: rows[0].total,
    facets: rows[0].facets,
    items: rows.filter((row): row is PageRow & ProductLedgerRawRow => row.seq !== null),
  };
}

export async function queryPublicMovementsSql(
  db: Queryable,
  requestCode: string,
  params: { dispatch?: string; page?: number; pageSize?: number; sort?: 'oldest' | 'recent' },
) {
  const {
    rows: [request],
  } = await db.query<{ id: string }>('SELECT id FROM logistics.requests WHERE public_code = $1', [
    await resolveCode(db, requestCode),
  ]);
  if (!request) return null;

  let dispatchId: string | null = null;
  if (params.dispatch !== undefined) {
    const {
      rows: [match],
    } = await db.query<{ id: string }>(
      `SELECT d.id FROM logistics.dispatches d
       JOIN logistics.assignments a ON a.id = d.assignment_id
       WHERE a.request_id = $1 AND d.public_code = $2`,
      [request.id, await resolveCode(db, params.dispatch)],
    );
    if (!match) return null;
    dispatchId = match.id;
  }

  const cte = buildProductLedgerCte(
    `e.request_id = $2
     AND e.public_category IS NOT NULL
     AND e.event_type = ANY($1::text[])
     AND ($3::uuid IS NULL OR coalesce(d_direct.id, d_receipt.id, d_assign.id) = $3)`,
  );
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 10));
  const requestedPage = Math.max(1, params.page ?? 1);
  const orderSql =
    params.sort === 'oldest'
      ? 'occurred_at ASC, seq::bigint ASC, product_name ASC NULLS LAST, product_id ASC NULLS LAST'
      : recentLedgerOrder;
  const { total, items: rows } = await ledgerPage(
    db,
    cte,
    [PUBLIC_DB_EVENT_TYPES, request.id, dispatchId],
    pageSize,
    requestedPage,
    orderSql,
  );
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, requestedPage);
  const offset = (page - 1) * pageSize;
  const items = rows.map(projectLedgerRow).filter((row) => row !== null);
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

export async function queryPublicMovementsExportSql(
  db: Queryable,
  requestCode: string,
  params: { dispatch?: string; sort?: 'oldest' | 'recent'; limit?: number } = {},
) {
  const {
    rows: [request],
  } = await db.query<{ id: string }>('SELECT id FROM logistics.requests WHERE public_code = $1', [
    await resolveCode(db, requestCode),
  ]);
  if (!request) return null;

  let dispatchId: string | null = null;
  if (params.dispatch !== undefined) {
    const {
      rows: [match],
    } = await db.query<{ id: string }>(
      `SELECT d.id FROM logistics.dispatches d
       JOIN logistics.assignments a ON a.id = d.assignment_id
       WHERE a.request_id = $1 AND d.public_code = $2`,
      [request.id, await resolveCode(db, params.dispatch)],
    );
    if (!match) return null;
    dispatchId = match.id;
  }

  const cte = buildProductLedgerCte(
    `e.request_id = $2
     AND e.public_category IS NOT NULL
     AND e.event_type = ANY($1::text[])
     AND ($3::uuid IS NULL OR coalesce(d_direct.id, d_receipt.id, d_assign.id) = $3)`,
  );
  const cap = Math.min(5000, Math.max(1, params.limit ?? 5000));
  const orderSql =
    params.sort === 'oldest'
      ? 'occurred_at ASC, seq::bigint ASC, product_name ASC NULLS LAST, product_id ASC NULLS LAST'
      : recentLedgerOrder;
  const { rows: countRows } = await db.query<{ total: number }>(
    `${cte} SELECT count(*)::int AS total FROM product_rows`,
    [PUBLIC_DB_EVENT_TYPES, request.id, dispatchId],
  );
  const total = countRows[0]?.total ?? 0;
  const { rows } = await db.query<ProductLedgerRawRow>(
    `${cte}
     SELECT * FROM product_rows
     ORDER BY ${orderSql}
     LIMIT $4`,
    [PUBLIC_DB_EVENT_TYPES, request.id, dispatchId, cap + 1],
  );
  const truncated = rows.length > cap;
  const items = (truncated ? rows.slice(0, cap) : rows)
    .map(projectLedgerRow)
    .filter((row): row is NonNullable<typeof row> => row !== null);
  return { items, total, truncated };
}

export async function queryPublicTransactionsSql(
  db: Queryable,
  params: {
    page?: number;
    pageSize?: number;
    category?: string;
    department?: string;
    q?: string;
    sort?: string;
    from?: string;
    to?: string;
    csv?: boolean;
    exportLimit?: number;
  } = {},
) {
  const rawCategory =
    typeof params.category === 'string' &&
    ALLOWED_CATEGORIES.has(params.category) &&
    params.category !== 'all'
      ? params.category
      : null;
  const category = rawCategory === 'reservas' ? 'aportes' : rawCategory;
  const department =
    typeof params.department === 'string' && /^(?:0[1-9]|1[0-9]|2[0-5])$/.test(params.department)
      ? params.department
      : null;
  const term = typeof params.q === 'string' ? params.q.trim().slice(0, 60) : '';
  const q = PUBLIC_CODE_REGEX.test(term)
    ? (await resolveCode(db, term.toUpperCase())).toLowerCase()
    : term.toLowerCase();
  const orderSql =
    params.sort === 'oldest'
      ? 'occurred_at ASC, seq::bigint ASC, product_name ASC NULLS LAST, product_id ASC NULLS LAST'
      : recentLedgerOrder;
  let fromDate = cleanIsoDate(params.from);
  let toDate = cleanIsoDate(params.to);
  if (fromDate && toDate && fromDate > toDate) [fromDate, toDate] = [toDate, fromDate];
  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(String(params.pageSize ?? 20), 10) || 20),
  );
  const requestedPage = Math.max(1, Number.parseInt(String(params.page ?? 1), 10) || 1);

  const {
    dbTypes: actionMatchDbTypes,
    incidentKinds: incidentMatchKinds,
    matchFullWithdraw,
    matchPartialWithdraw,
    matchDefaultIncident,
    matchObservedDelivery,
    matchConfirmedDelivery,
  } = matchingActionFilters(q);
  const pattern = q ? `%${q.replace(/[%_\\]/g, '\\$&')}%` : null;

  const cte = buildProductLedgerCte(
    `e.public_category IS NOT NULL
     AND e.request_id IS NOT NULL
     AND e.event_type = ANY($1::text[])
     AND ($2::date IS NULL OR e.occurred_at >= ($2::date::timestamp AT TIME ZONE 'America/Lima'))
     AND ($3::date IS NULL OR e.occurred_at < (($3::date + 1)::timestamp AT TIME ZONE 'America/Lima'))
     AND ($13::text IS NULL OR left(o.district_code, 2) = $13)`,
  );

  const countsByCategory: Record<string, number> = {
    all: 0,
    solicitudes: 0,
    aportes: 0,
    traslados: 0,
    entregas: 0,
    incidencias: 0,
  };
  const matchSql = `
    ($4::text IS NULL OR pr.public_category = $4)
      AND (
        $5::text IS NULL
        OR lower(pr.request_code) LIKE $5 ESCAPE '\\'
        OR lower(coalesce(pr.dispatch_code, '')) LIKE $5 ESCAPE '\\'
        OR lower(coalesce(pr.community_name, '')) LIKE $5 ESCAPE '\\'
        OR lower(pr.district_name) LIKE $5 ESCAPE '\\'
        OR lower(coalesce(pr.province_name, '')) LIKE $5 ESCAPE '\\'
        OR lower(coalesce(pr.department_name, '')) LIKE $5 ESCAPE '\\'
        OR lower(coalesce(pr.product_name, '')) LIKE $5 ESCAPE '\\'
        OR lower(coalesce(pr.product_unit, '')) LIKE $5 ESCAPE '\\'
        OR pr.event_type = ANY($6::text[])
        OR (
          pr.event_type IN ('INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')
          AND (
            pr.incident_kind = ANY($7::text[])
            OR ($10::boolean AND (pr.incident_kind IS NULL OR pr.incident_kind = 'INTERRUPCION'))
          )
        )
        OR (
          pr.event_type = 'RETIRO_REGISTRADO'
          AND (
            ($8::boolean AND NOT pr.partial)
            OR ($9::boolean AND pr.partial)
          )
        )
        OR (
          pr.event_type = 'RECEPCION_CON_OBSERVACIONES'
          AND (
            ($11::boolean AND (coalesce(pr.line_damaged, 0) + coalesce(pr.line_wrong, 0) + coalesce(pr.line_missing, 0)) > 0)
            OR ($12::boolean AND (coalesce(pr.line_damaged, 0) + coalesce(pr.line_wrong, 0) + coalesce(pr.line_missing, 0)) = 0)
          )
        )
      )`;

  const filterValues = [
    PUBLIC_DB_EVENT_TYPES,
    fromDate,
    toDate,
    category,
    pattern,
    actionMatchDbTypes,
    incidentMatchKinds,
    matchFullWithdraw,
    matchPartialWithdraw,
    matchDefaultIncident,
    matchObservedDelivery,
    matchConfirmedDelivery,
    department,
  ];

  const isExport = Boolean(params.csv || params.exportLimit);
  const exportCap = Math.min(5000, Math.max(1, params.exportLimit ?? 5000));
  let total = 0;
  let fetchedRows: ProductLedgerRawRow[];
  if (isExport) {
    const { rows } = await db.query<ProductLedgerRawRow>(
      `${cte}
       SELECT pr.* FROM product_rows pr WHERE ${matchSql}
       ORDER BY ${orderSql} LIMIT $14`,
      [...filterValues, exportCap + 1],
    );
    fetchedRows = rows;
  } else {
    const result = await ledgerPage(
      db,
      cte,
      filterValues,
      pageSize,
      requestedPage,
      orderSql,
      matchSql,
    );
    fetchedRows = result.items;
    total = result.total;
    for (const [name, count] of Object.entries(result.facets ?? {})) {
      if (Object.hasOwn(countsByCategory, name)) countsByCategory[name] = count;
      countsByCategory.all += count;
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, requestedPage);
  const offset = (page - 1) * pageSize;
  const csvTruncated = Boolean(isExport && fetchedRows.length > exportCap);
  const rawRows = csvTruncated ? fetchedRows.slice(0, exportCap) : fetchedRows;
  const items = rawRows
    .map(projectLedgerRow)
    .filter((row): row is NonNullable<typeof row> => row !== null);

  return {
    items,
    filteredTotal: isExport ? items.length : total,
    pagination: {
      page,
      pageSize,
      total: isExport ? items.length : total,
      totalPages,
      from: (isExport ? items.length : total) === 0 ? 0 : offset + 1,
      to: offset + items.length,
    },
    facets: {
      countsByCategory,
      emergencies: [],
    },
    csvRows: isExport ? items : [],
    csvTruncated,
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
  if (!PUBLIC_CODE_REGEX.test(normalized)) return null;

  const byRequest = normalized.startsWith('ALV-');
  const matchedBy = byRequest ? 'request' : 'dispatch';
  const canonical = await resolveCode(db, normalized);
  const focusedDispatchCode = byRequest ? null : canonical;
  const match = byRequest
    ? 'r.public_code = $1'
    : `r.id = (
    SELECT a.request_id FROM logistics.dispatches d
    JOIN logistics.assignments a ON a.id = d.assignment_id
    WHERE d.public_code = $1
  )`;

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
    products: Array<{ product_id: string; quantity: number; name: string; unit: string }>;
  }>(
    `SELECT
       r.id,
       r.public_code,
       r.created_at,
       o.name AS community_name,
       t.name AS district_name,
       p.name AS province_name,
       dep.name AS department_name,
       coalesce((SELECT json_agg(json_build_object(
         'product_id', l.product_id, 'quantity', l.quantity, 'name', product.name, 'unit', product.unit
       ) ORDER BY l.product_id)
       FROM logistics.request_lines l
       JOIN logistics.products product ON product.id = l.product_id
       WHERE l.request_id = r.id), '[]'::json) AS products
     FROM logistics.requests r
     JOIN org.organizations o ON o.id = r.community_id
     JOIN territory.districts t ON t.code = o.district_code
     JOIN territory.provinces p ON p.code = t.province_code
     JOIN territory.departments dep ON dep.code = p.department_code
     WHERE ${match}`,
    [canonical],
  );
  if (!reqRow) return null;
  const requestId = reqRow.id;
  // Keep zeroed lines for historical shipments; only positive quantities are current needs.
  const products = new Map(reqRow.products.map((line) => [line.product_id, line]));
  const reqLines = reqRow.products.filter((line) => line.quantity > 0);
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
    public_code: string;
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
    `SELECT d.id, d.public_code, d.assignment_id, d.state, d.created_at, d.accepted_by,
      d.withdrawn_at, d.arrived_at,
      (SELECT count(*)::int FROM audit.events e
        WHERE e.entity_id = d.id AND e.event_type IN ('INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')) AS incidents_count,
      (SELECT coalesce(e.data->'detail'->>'kind', e.data->>'kind') FROM audit.events e
        WHERE e.entity_id = d.id AND e.event_type IN ('INCIDENCIA_REGISTRADA', 'DISPATCH_INCIDENT')
        ORDER BY e.seq DESC LIMIT 1) AS latest_incident_kind,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id, 'sent', l.sent, 'returned', l.returned, 'lost', l.lost
      ) ORDER BY l.product_id) FROM logistics.dispatch_lines l WHERE l.dispatch_id = d.id), '[]'::jsonb) AS lines,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id,
        'quantity', CASE
          WHEN d.state IN ('RETIRO_IMPOSIBLE', 'CANCELADO') THEN l.quantity
          ELSE l.quantity - l.released
        END
      ) ORDER BY l.product_id) FROM logistics.assignment_lines l
        WHERE l.assignment_id = d.assignment_id
          AND (d.state IN ('RETIRO_IMPOSIBLE', 'CANCELADO') OR l.quantity > l.released)), '[]'::jsonb) AS planned_lines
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
      excludedBefore: number;
      unresolvedDifferences: number;
    }>;
  }>(
    `SELECT x.id, x.dispatch_id, x.confirmed_at, x.final,
      EXISTS (SELECT 1 FROM logistics.evidence_files ef WHERE ef.receipt_id = x.id) AS has_evidence,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'productId', l.product_id, 'conforming', l.conforming,
        'damaged', l.damaged, 'wrong', l.wrong, 'missing', l.missing,
        'excludedBefore', l.excluded_before,
        'unresolvedDifferences', greatest(
          (l.damaged + l.wrong + l.missing)
          - least(
              l.damaged + l.wrong + l.missing,
              coalesce(rep.quantity, 0)
              + least(l.missing, greatest(dl.returned + dl.lost - l.excluded_before, 0))
            ),
          0
        )
      ) ORDER BY l.product_id)
      FROM logistics.receipt_lines l
      JOIN logistics.dispatch_lines dl ON dl.dispatch_id = l.dispatch_id AND dl.product_id = l.product_id
      LEFT JOIN logistics.replacements rep ON rep.receipt_id = x.id AND rep.product_id = l.product_id
      WHERE l.receipt_id = x.id), '[]'::jsonb) AS lines
     FROM logistics.receipts x
     JOIN logistics.dispatches d ON d.id = x.dispatch_id
     JOIN logistics.assignments a ON a.id = d.assignment_id
     WHERE a.request_id = $1
     ORDER BY x.confirmed_at, x.id`,
    [requestId],
  );
  const timelineCte = buildProductLedgerCte(
    `e.request_id = $2
     AND e.public_category IS NOT NULL
     AND e.event_type = ANY($1::text[])`,
  );
  const { rows: timelineRaw } = await db.query<ProductLedgerRawRow>(
    `${timelineCte}
     SELECT * FROM product_rows
     ORDER BY ${recentLedgerOrder}
     LIMIT 15`,
    [PUBLIC_DB_EVENT_TYPES, requestId],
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
  const receiptByDispatch = new Map(receipts.map((r) => [r.dispatch_id, r]));
  const finalReceiptDispatchIds = new Set(finalReceipts.map((r) => r.dispatch_id));
  const receiptAssignmentIds = new Set(
    dispatchesRaw.filter((d) => receiptByDispatch.has(d.id)).map((d) => d.assignment_id),
  );

  const activeAssignments = assignments.filter(
    (a) => a.state !== 'LIBERADA' && a.state !== 'CANCELADA' && a.state !== 'CON_INCIDENCIA',
  );
  const engagedAssignments = assignments.filter(
    (a) =>
      (a.state !== 'LIBERADA' && a.state !== 'CANCELADA' && a.state !== 'CON_INCIDENCIA') ||
      receiptAssignmentIds.has(a.id),
  );
  const activeDispatches = dispatchesRaw.filter(
    (x) => !['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state),
  );
  const engagedDispatches = dispatchesRaw.filter(
    (x) =>
      !['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state) ||
      finalReceiptDispatchIds.has(x.id),
  );
  const hasClosedWithoutReceipt = dispatchesRaw.some(
    (x) =>
      !finalReceiptDispatchIds.has(x.id) &&
      ['DEVUELTO', 'CANCELADO', 'RETIRO_IMPOSIBLE', 'CONCILIADO'].includes(x.state),
  );

  const items = reqLines.map((rl) => {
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
      if (!line) return acc;
      return (
        acc + (r.final ? line.unresolvedDifferences : line.damaged + line.wrong + line.missing)
      );
    }, 0);
    return {
      productId: rl.product_id,
      name: rl.name,
      unit: rl.unit,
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
  const unitsDelivered = finalReceipts.reduce(
    (sum, r) =>
      sum +
      r.lines.reduce((n, l) => n + (products.get(l.productId)?.quantity ? l.conforming : 0), 0),
    0,
  );

  const hasCommitment = unitsCommitted > 0 || engagedAssignments.length > 0;
  const hasPrepared =
    engagedAssignments.some((a) => Boolean(a.prepared_at)) || engagedDispatches.length > 0;
  const hasInTransit = engagedDispatches.some(
    (x) => Boolean(x.withdrawn_at) || ['EN_TRANSITO', 'LLEGADA_REGISTRADA'].includes(x.state),
  );
  const hasArrival =
    engagedDispatches.some((x) => Boolean(x.arrived_at) || x.state === 'LLEGADA_REGISTRADA') ||
    receipts.length > 0;
  const hasConfirmed = finalReceipts.length > 0 && !hasPartialReceipt;
  const hasInterrupted = activeDispatches.some((x) => x.state === 'INTERRUMPIDO');
  const hasUnresolvedObservations = items.some((i) => i.differences > 0);
  const hasObservations = hasUnresolvedObservations;
  const dispatchedAssignmentIds = new Set(dispatchesRaw.map((d) => d.assignment_id));
  const openCommitmentsExist = activeAssignments.some(
    (a) => !dispatchedAssignmentIds.has(a.id) && a.lines.some((l) => l.effectiveQuantity > 0),
  );
  const openNonFinalDispatchesExist = activeDispatches.some(
    (x) => !finalReceiptDispatchIds.has(x.id),
  );
  const allProductsCoveredAndFinal =
    items.length > 0 &&
    !hasPartialReceipt &&
    !hasInterrupted &&
    !openCommitmentsExist &&
    !openNonFinalDispatchesExist &&
    items.every((i) => i.confirmed + i.differences >= i.requested);

  let stage = 1;
  let stageLabel = 'Solicitud registrada';
  let state = 'PRESENTADA';
  if (hasConfirmed && allProductsCoveredAndFinal && !hasUnresolvedObservations) {
    stage = 5;
    stageLabel = 'Entregada y confirmada';
    state = 'ENTREGADA';
  } else if (hasConfirmed && allProductsCoveredAndFinal && hasUnresolvedObservations) {
    stage = 5;
    stageLabel = 'Entregada con observaciones';
    state = 'CON_OBSERVACIONES';
  } else if (hasConfirmed) {
    stage = 5;
    stageLabel = hasUnresolvedObservations
      ? 'Recepción final con observaciones'
      : 'Recepción final de parte de la ayuda';
    state = hasUnresolvedObservations ? 'CON_OBSERVACIONES' : 'PARCIAL';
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
    ...engagedAssignments.map((a) => iso(a.prepared_at ?? a.created_at)),
    ...engagedDispatches.flatMap((x) => [
      iso(x.withdrawn_at),
      iso(x.arrived_at),
      iso(x.created_at),
    ]),
    ...receipts.map((r) => iso(r.confirmed_at)),
  ]
    .filter((v): v is string => Boolean(v))
    .sort();

  const firstCommittedAt =
    engagedAssignments
      .map((a) => iso(a.created_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const firstPreparedAt =
    engagedAssignments
      .map((a) => iso(a.prepared_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const firstWithdrawnAt =
    engagedDispatches
      .map((x) => iso(x.withdrawn_at))
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;
  const firstArrivedAt =
    engagedDispatches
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
  const ngosInvolved = engagedAssignments.length ? ['Organización aliada'] : [];
  const brigadesInvolved = engagedDispatches.length ? ['Brigada voluntaria'] : [];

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
  const dispatches = dispatchesRaw.map((x) => {
    const receipt = receiptByDispatch.get(x.id);
    const assignment = assignmentById.get(x.assignment_id);
    const isClosedNoReceipt = !receipt?.final && ['DEVUELTO', 'CONCILIADO'].includes(x.state);
    const activeLines = x.withdrawn_at
      ? x.lines
          .map((l) => {
            const rLine = receipt?.lines.find((rl) => rl.productId === l.productId);
            const quantity = receipt?.final
              ? Math.max(0, l.sent - (rLine?.excludedBefore ?? 0))
              : isClosedNoReceipt
                ? l.sent
                : Math.max(0, l.sent - l.returned - l.lost);
            return { productId: l.productId, quantity };
          })
          .filter((l) => l.quantity > 0)
      : x.planned_lines;
    const incidentKind =
      x.latest_incident_kind && SAFE_INCIDENT_KINDS.has(x.latest_incident_kind)
        ? x.latest_incident_kind
        : null;
    return {
      code: x.public_code,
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
    .map(projectLedgerRow)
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
    zone: reqRow.department_name || 'Perú',
    emergencyId: null,
    emergencyName: null,
    emergencyState: null,
    stage,
    stageLabel,
    progressPercent: coveragePercent(unitsDelivered, unitsRequested),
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
  if (text.length > 0 && (text.charCodeAt(0) < 0x20 || /^\s*[=+\-@|]/.test(text))) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function publicTransactionsToCsv(
  rows: Array<{
    at: string | null;
    categoryLabel: string;
    type?: string;
    actionLabel: string;
    code: string | null;
    trackCode: string | null;
    communityName?: string | null;
    communeName?: string | null;
    provinceName?: string | null;
    departmentName?: string | null;
    productName?: string | null;
    productUnit?: string | null;
    quantity?: number;
    expectedQuantity?: number | null;
    observations?: number;
    summary: string;
    units: number;
  }>,
) {
  const header = [
    'Fecha y hora (Perú)',
    'Categoría',
    'Movimiento',
    'Comunidad',
    'Distrito',
    'Provincia',
    'Departamento',
    'Producto',
    'Unidad',
    'Cantidad',
    'Esperado',
    'Con observaciones',
    'Tipo de código',
    'Código',
    'Solicitud',
    'Resumen',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    const expected =
      row.expectedQuantity !== null && row.expectedQuantity !== undefined
        ? row.expectedQuantity
        : '';
    const obsVal = isReceiptLedgerEvent(row.type) ? (row.observations ?? 0) : '';
    lines.push(
      [
        formatLimaIsoStamp(row.at),
        row.categoryLabel,
        row.actionLabel,
        row.communityName ?? '',
        formatPlaceText(row.communeName),
        formatPlaceText(row.provinceName),
        formatPlaceText(row.departmentName),
        row.productName ?? '',
        row.productUnit ?? '',
        row.quantity ?? row.units ?? 0,
        expected,
        obsVal,
        codeKindLabel(row.code),
        row.code ?? '',
        row.trackCode ?? '',
        formatLedgerActionSummary(row),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
