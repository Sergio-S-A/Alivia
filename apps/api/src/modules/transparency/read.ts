import { fail, required, type Queryable } from '../../infra/database.ts';
import { need, type Actor } from '../identity/permissions.ts';

// @ts-expect-error Document generator will be migrated to TypeScript in a subsequent cleanup.
import { manifest, deliveryAct } from '../../documents.mjs';

interface ExportRow {
  id: string;
  dispatch_id: string;
  dispatch_code: string;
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
    `SELECT x.id,x.dispatch_id,d.public_code AS dispatch_code,r.id AS request_id,r.public_code AS code,x.confirmed_at,x.observation,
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
    code: row.dispatch_code || row.dispatch_id,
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
