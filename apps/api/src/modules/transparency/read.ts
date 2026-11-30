import type { z } from 'zod';
import type { publicCase, publicEvent, Pagination } from '@alivia/contracts/api';
import { fail, readPage, required, type Queryable } from '../../infra/database.ts';
import { need, type Actor } from '../identity/permissions.ts';

// @ts-expect-error The existing document generator is also used by the SQLite application.
import { manifest, deliveryAct } from '../../documents.mjs';

type PublicCase = z.infer<typeof publicCase>;
type PublicEvent = z.infer<typeof publicEvent>;
const stages = `CASE
  WHEN EXISTS (SELECT 1 FROM logistics.assignments a JOIN logistics.dispatches d ON d.assignment_id=a.id
    JOIN logistics.receipts x ON x.dispatch_id=d.id WHERE a.request_id=r.id) THEN 'delivered'
  WHEN r.legacy_case_state='FINALIZADA' THEN 'closed'
  WHEN EXISTS (SELECT 1 FROM logistics.assignments a JOIN logistics.dispatches d ON d.assignment_id=a.id
    WHERE a.request_id=r.id AND d.state IN ('EN_TRANSITO','LLEGADA_REGISTRADA','INTERRUMPIDO') AND d.withdrawn_at IS NOT NULL)
    THEN 'transit'
  ELSE 'open' END`;
const cases = `SELECT r.public_code AS code,t.name AS district,
  to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
  ${stages} AS stage, COALESCE((
    SELECT jsonb_agg(jsonb_build_object('productId',b.product_id,'name',p.name,'requested',b.quantity,
      'committed',b.committed,'received',b.received) ORDER BY p.id)
    FROM logistics.request_balances b JOIN logistics.products p ON p.id=b.product_id WHERE b.request_id=r.id AND b.quantity>0),'[]') AS lines
  FROM logistics.requests r JOIN org.organizations o ON o.id=r.community_id JOIN territory.districts t ON t.code=o.district_code`;
const events = `SELECT e.seq::text AS seq,to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
   e.public_category AS category,e.event_type AS type,r.public_code AS "trackingCode"
   FROM audit.events e JOIN logistics.requests r ON r.id=e.request_id WHERE e.public_category IS NOT NULL`;

export async function listCases(db: Queryable, page: Pagination, stage?: string) {
  return readPage<PublicCase>(db, page, {
    sql: `SELECT * FROM (${cases}) c WHERE $1::text IS NULL OR stage=$1`,
    order: '"createdAt" DESC,code',
    values: [stage ?? null],
  });
}
export async function trackCase(db: Queryable, code: string) {
  const result = await required<PublicCase>(
    db,
    cases +
      ` WHERE r.public_code=$1 OR r.id=(
        SELECT a.request_id FROM logistics.dispatches d
        JOIN logistics.assignments a ON a.id=d.assignment_id WHERE d.legacy_public_code=$1
      )`,
    [code.toUpperCase()],
    'No se encontró ese código de seguimiento.',
  );
  const { rows } = await db.query<PublicEvent>(
    `SELECT at,category,type,"trackingCode" FROM (${events}) e WHERE "trackingCode"=$1 ORDER BY seq::bigint DESC LIMIT 50`,
    [result.code],
  );
  return { ...result, events: rows };
}
export async function listPublicEvents(db: Queryable, page: Pagination, category?: string) {
  return readPage<PublicEvent>(db, page, {
    sql: `SELECT * FROM (${events}) e WHERE $1::text IS NULL OR category=$1`,
    order: 'seq::bigint DESC',
    values: [category ?? null],
  });
}

export function publicCsv(rows: PublicEvent[]) {
  const cell = (input: string) =>
    '"' + input.replace(/"/g, '""').replace(/^([=+@\-\t\r\n])/, "'$1") + '"';
  return (
    [
      'Fecha,Categoría,Registro,Seguimiento',
      ...rows.map((e) => [e.at, e.category, e.type, e.trackingCode].map(cell).join(',')),
    ].join('\r\n') + '\r\n'
  );
}

interface ExportRow {
  id: string;
  dispatch_id: string;
  request_id: string;
  code: string;
  ngo_id: string;
  ngo_name: string;
  warehouse_id: string;
  origin_name: string;
  brigade_id: string;
  brigade_name: string;
  community_id: string;
  destination_name: string;
  destination_reference: string;
  destination_latitude: number;
  destination_longitude: number;
  withdrawn_at: Date;
  confirmed_at: Date;
  confirmed_by: string;
  observation: string;
  evidence_name: string | null;
}
interface ExportLine {
  productId: string;
  name: string;
  unit: string;
  sent: number;
  conforming: number;
  damaged: number;
  wrong: number;
  missing: number;
  reason: string;
  excludedBeforeReceipt: number;
}
export async function receiptDocument(db: Queryable, actor: Actor, id: string, excel: boolean) {
  const communityId = need(actor, 'COM', 'receipts');
  const row = await required<ExportRow>(
    db,
    `SELECT x.id,x.dispatch_id,r.id AS request_id,r.public_code AS code,x.confirmed_at,x.observation,
     u.name AS confirmed_by,d.brigade_id,b.name AS brigade_name,d.withdrawn_at,a.ngo_id,n.name AS ngo_name,a.warehouse_id,a.origin_name,
     r.community_id,r.destination_name,r.destination_reference,r.destination_latitude,r.destination_longitude,
     (SELECT file_name FROM logistics.evidence_files WHERE receipt_id=x.id ORDER BY created_at LIMIT 1) AS evidence_name
    FROM logistics.receipts x JOIN logistics.dispatches d ON d.id=x.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id
    JOIN logistics.requests r ON r.id=a.request_id JOIN org.organizations b ON b.id=d.brigade_id JOIN org.organizations n ON n.id=a.ngo_id
    JOIN identity.users u ON u.id=x.confirmed_by WHERE x.id=$1 AND r.community_id=$2 AND x.final`,
    [id, communityId],
    'Comprobante no disponible para esta comunidad.',
  );
  const { rows: lines } = await db.query<ExportLine>(
    `SELECT l.product_id AS "productId",p.name,p.unit,d.sent,l.conforming,
    l.damaged,l.wrong,l.missing,l.reason,l.excluded_before AS "excludedBeforeReceipt" FROM logistics.receipt_lines l
    JOIN logistics.dispatch_lines d USING(dispatch_id,product_id) JOIN logistics.products p ON p.id=l.product_id
    WHERE l.receipt_id=$1 ORDER BY l.product_id`,
    [id],
  );
  if (!lines.length) fail(409, 'El comprobante no tiene cantidades registradas.');
  const snapshot = {
    products: lines.map((l) => ({ id: l.productId, name: l.name, unit: l.unit })),
    requests: [{ id: row.request_id, code: row.code }],
    ngos: [{ id: row.ngo_id, name: row.ngo_name }],
    warehouses: [{ id: row.warehouse_id, name: row.origin_name }],
    brigades: [{ id: row.brigade_id, name: row.brigade_name }],
    communes: [],
  };
  const dispatch = {
    code: row.dispatch_id,
    requestId: row.request_id,
    ngoId: row.ngo_id,
    warehouseId: row.warehouse_id,
    brigadeId: row.brigade_id,
    withdrawnAt: row.withdrawn_at.toISOString(),
    destination: {
      name: row.destination_name,
      reference: row.destination_reference,
      position: [row.destination_latitude, row.destination_longitude],
    },
    lines: lines.map((l) => ({ productId: l.productId, quantity: l.sent })),
  };
  const receipt = {
    confirmedAt: row.confirmed_at.toISOString(),
    confirmedBy: row.confirmed_by,
    observation: row.observation,
    state: lines.some((l) => l.damaged + l.wrong + l.missing) ? 'CON_OBSERVACIONES' : 'CONFORME',
    lines,
    evidence: row.evidence_name ? { name: row.evidence_name } : undefined,
  };
  return {
    file: (await (excel ? manifest : deliveryAct)(snapshot, dispatch, receipt)) as Buffer,
    code: dispatch.code,
  };
}
