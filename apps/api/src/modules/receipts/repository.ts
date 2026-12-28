import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { evidenceUpload, receive, replacement } from '@alivia/contracts/api';
import { audit } from '../audit/repository.ts';
import { dispatchLines, lockDispatch } from '../dispatch/repository.ts';
import { requestRecord } from '../requests/repository.ts';
import { need, type Actor } from '../identity/permissions.ts';
import { fail, required, type PoolClient, type Queryable } from '../../infra/database.ts';
import type { Attachment, ObjectStorage } from '../../infra/storage.ts';

type FileRow = Attachment & {
  id: string;
  receipt_id: string | null;
  uploaded_by: string;
  expires_at: Date;
};
interface ReceiptRow {
  id: string;
  dispatch_id: string;
  final: boolean;
  version: number;
}

async function writableDispatch(db: Queryable, actor: Actor, id: string) {
  const communityId = need(actor, 'COM', 'receipts');
  return required<{ id: string; state: string }>(
    db,
    `SELECT d.id,d.state FROM logistics.dispatches d
    JOIN logistics.assignments a ON a.id=d.assignment_id JOIN logistics.requests r ON r.id=a.request_id
    WHERE d.id=$1 AND r.community_id=$2`,
    [id, communityId],
    'Recepción no disponible para esta comunidad.',
  );
}

function configured(storage?: ObjectStorage): ObjectStorage {
  if (!storage) fail(503, 'Configura el almacenamiento de evidencias antes de cargar archivos.');
  return storage;
}

export async function reserveUpload(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof evidenceUpload>,
  storage?: ObjectStorage,
) {
  configured(storage);
  await writableDispatch(db, actor, id);
  const { row } = await lockDispatch(db, id);
  if (row.state !== 'LLEGADA_REGISTRADA')
    fail(409, 'La entrega aún no está disponible para recepción.');
  const pending = await db.query(
    'SELECT 1 FROM logistics.receipts WHERE dispatch_id=$1 AND final',
    [id],
  );
  if (pending.rows.length) fail(409, 'La recepción ya está finalizada.');
  await db.query(
    'DELETE FROM logistics.evidence_files WHERE dispatch_id=$1 AND receipt_id IS NULL AND expires_at<=now()',
    [id],
  );
  const fileId = randomUUID();
  await db.query(
    `INSERT INTO logistics.evidence_files
    (id,dispatch_id,uploaded_by,file_name,storage_key,mime_type,size_bytes,sha256,expires_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '30 minutes')`,
    [
      fileId,
      id,
      actor.id,
      input.name,
      'receipts/' + id + '/' + fileId,
      input.mimeType,
      input.size,
      input.sha256,
    ],
  );
  return { id: fileId };
}

export async function signedUpload(
  db: Queryable,
  actor: Actor,
  fileId: string,
  storage?: ObjectStorage,
) {
  const file = await required<FileRow & { dispatch_id: string }>(
    db,
    'SELECT * FROM logistics.evidence_files WHERE id=$1 AND uploaded_by=$2 AND receipt_id IS NULL',
    [fileId, actor.id],
  );
  await writableDispatch(db, actor, file.dispatch_id);
  return { id: file.id, ...(await configured(storage).upload(file, file.expires_at)) };
}

export async function signedDownload(
  db: Queryable,
  actor: Actor,
  fileId: string,
  storage?: ObjectStorage,
) {
  const file = await required<FileRow>(
    db,
    `SELECT e.* FROM logistics.evidence_files e
    JOIN logistics.dispatches d ON d.id=e.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id
    JOIN logistics.requests r ON r.id=a.request_id
    WHERE e.id=$1 AND e.receipt_id IS NOT NULL AND
      ($2='COM' AND r.community_id=$3 OR $2='ONG' AND a.ngo_id=$3 OR $2='BRI' AND d.brigade_id=$3)`,
    [fileId, actor.role, actor.organizationId],
    'Evidencia no disponible para esta cuenta.',
  );
  await audit(db, actor, 'EVIDENCIA_CONSULTADA', file.id);
  return configured(storage).download(file);
}

export async function confirmEvidenceUploads(
  db: Queryable,
  actor: Actor,
  id: string,
  evidenceIds: string[],
  storage?: ObjectStorage,
  idempotencyKey?: string,
) {
  if (!evidenceIds.length) return;
  if (idempotencyKey) {
    const existing = await db.query('SELECT 1 FROM audit.idempotency WHERE key=$1 LIMIT 1', [
      idempotencyKey,
    ]);
    if (existing.rowCount) return;
  }
  await writableDispatch(db, actor, id);
  const uniqueIds = [...new Set(evidenceIds)];
  if (uniqueIds.length !== evidenceIds.length) fail(422, 'Hay evidencias repetidas.');
  const { rows: files } = await db.query<FileRow>(
    `SELECT * FROM logistics.evidence_files
      WHERE id=ANY($1) AND dispatch_id=$2 AND uploaded_by=$3 AND receipt_id IS NULL AND expires_at>now()
      ORDER BY id`,
    [uniqueIds, id, actor.id],
  );
  if (files.length !== uniqueIds.length)
    fail(422, 'Selecciona evidencias autorizadas y vigentes de esta entrega.');
  for (const file of files) await configured(storage).confirm(file);
}

export async function receiveDispatch(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof receive>,
  storage?: ObjectStorage,
  preconfirmed = false,
) {
  await writableDispatch(db, actor, id);
  const { row, assignment } = await lockDispatch(db, id);
  if (row.state !== 'LLEGADA_REGISTRADA')
    fail(409, 'La brigada debe registrar la llegada primero.');
  if (
    (
      await db.query(
        'SELECT 1 FROM logistics.returns WHERE dispatch_id=$1 AND accepted_by IS NULL',
        [id],
      )
    ).rows.length
  )
    fail(409, 'Confirma la devolución pendiente antes de recibir.');
  let {
    rows: [receipt],
  } = await db.query<ReceiptRow>(
    'SELECT id,dispatch_id,final,version FROM logistics.receipts WHERE dispatch_id=$1 FOR UPDATE',
    [id],
  );
  if (receipt?.final || (receipt?.version ?? 0) !== input.version)
    fail(409, 'Revisa el estado y versión de la recepción.');
  const manifest = await dispatchLines(db, id);
  const evidenceIds = [...new Set(input.evidenceIds)];
  if (evidenceIds.length !== input.evidenceIds.length) fail(422, 'Hay evidencias repetidas.');
  const lines = new Map(input.lines.map((line) => [line.productId, line]));
  if (
    manifest.length !== lines.size ||
    input.lines.some((line) => !manifest.some((s) => s.product_id === line.productId))
  )
    fail(422, 'Revisa cada producto de la carga.');
  let counted = 0;
  for (const sent of manifest) {
    const line = lines.get(sent.product_id)!;
    const available = sent.sent - sent.returned - sent.lost - sent.accounted;
    const quantity = line.conforming + line.damaged + line.wrong + line.missing;
    if (
      quantity > available ||
      (input.final && quantity !== available) ||
      (!input.final && line.missing > 0)
    )
      fail(
        422,
        'Concilia las unidades pendientes de cada producto. Declara los faltantes en el conteo final.',
      );
    if (line.damaged + line.wrong + line.missing > 0 && !line.reason)
      fail(422, 'Explica las diferencias de cada producto.');
    counted += quantity;
  }
  if (!input.final && !counted)
    fail(422, 'La recepción parcial debe registrar cantidades físicas.');
  if (!receipt)
    receipt = await required<ReceiptRow>(
      db,
      `INSERT INTO logistics.receipts(dispatch_id,confirmed_by)
    VALUES ($1,$2) RETURNING id,dispatch_id,final,version`,
      [id, actor.id],
    );
  const files = evidenceIds.length
    ? (
        await db.query<FileRow>(
          `SELECT * FROM logistics.evidence_files
    WHERE id=ANY($1) AND dispatch_id=$2 AND uploaded_by=$3 AND receipt_id IS NULL AND expires_at>now()
    ORDER BY id FOR UPDATE`,
          [evidenceIds, id, actor.id],
        )
      ).rows
    : [];
  if (files.length !== evidenceIds.length)
    fail(422, 'Selecciona evidencias autorizadas y vigentes de esta entrega.');
  const {
    rows: [existingFiles],
  } = await db.query<{ total: number }>(
    'SELECT count(*)::int total FROM logistics.evidence_files WHERE receipt_id=$1',
    [receipt.id],
  );
  if (existingFiles.total + files.length > 8)
    fail(422, 'Registra hasta ocho evidencias por recepción.');
  if (!preconfirmed) {
    for (const file of files) await configured(storage).confirm(file);
  }
  if (files.length)
    await db.query('UPDATE logistics.evidence_files SET receipt_id=$2 WHERE id=ANY($1)', [
      evidenceIds,
      receipt.id,
    ]);
  for (const line of input.lines) {
    const sent = manifest.find((s) => s.product_id === line.productId)!;
    await db.query(
      `INSERT INTO logistics.receipt_lines
      (receipt_id,dispatch_id,product_id,conforming,damaged,wrong,missing,reason,excluded_before)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (receipt_id,product_id) DO UPDATE SET
      conforming=receipt_lines.conforming+excluded.conforming,damaged=receipt_lines.damaged+excluded.damaged,
      wrong=receipt_lines.wrong+excluded.wrong,missing=receipt_lines.missing+excluded.missing,
      reason=concat_ws(' | ',nullif(receipt_lines.reason,''),nullif(excluded.reason,'')),excluded_before=excluded.excluded_before`,
      [
        receipt.id,
        id,
        line.productId,
        line.conforming,
        line.damaged,
        line.wrong,
        line.missing,
        line.reason ?? '',
        sent.returned + sent.lost,
      ],
    );
  }
  await db.query(
    `UPDATE logistics.receipts SET confirmed_by=$2,confirmed_at=now(),version=version+1,final=$3,
    observation=coalesce($4,observation) WHERE id=$1`,
    [receipt.id, actor.id, input.final, input.observation ?? null],
  );
  const { rows } = await db.query(
    'SELECT 1 FROM logistics.receipt_lines WHERE receipt_id=$1 AND damaged+wrong+missing>0 LIMIT 1',
    [receipt.id],
  );
  const outcome = !input.final
    ? 'RECEPCION_PARCIAL'
    : rows.length
      ? 'RECEPCION_CON_OBSERVACIONES'
      : 'RECEPCION_CONFORME';
  if (input.final)
    await db.query('UPDATE logistics.assignments SET state=$2,version=version+1 WHERE id=$1', [
      assignment.id,
      rows.length ? 'CON_INCIDENCIA' : 'RECIBIDA',
    ]);
  await db.query('UPDATE logistics.dispatches SET version=version+1 WHERE id=$1', [id]);
  await audit(db, actor, outcome, receipt.id, {
    requestId: assignment.request_id,
    publicCategory: 'entregas',
    data: { lines: input.lines, evidenceIds },
  });
  return { id: receipt.id, version: input.version + 1 };
}

export async function authorizeReplacement(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof replacement>,
) {
  need(actor, 'COM', 'receipts');
  const initial = await required<ReceiptRow>(
    db,
    'SELECT id,dispatch_id,final,version FROM logistics.receipts WHERE id=$1',
    [id],
  );
  await writableDispatch(db, actor, initial.dispatch_id);
  const { assignment } = await lockDispatch(db, initial.dispatch_id);
  await requestRecord(db, assignment.request_id);
  const member = await required<{ responsible: boolean }>(
    db,
    'SELECT responsible FROM org.memberships WHERE id=$1',
    [actor.membershipId],
  );
  if (!member.responsible)
    fail(403, 'El responsable de la comunidad debe autorizar la reposición.');
  const receipt = await required<ReceiptRow>(
    db,
    'SELECT id,dispatch_id,final,version FROM logistics.receipts WHERE id=$1 FOR UPDATE',
    [id],
  );
  if (!receipt.final || receipt.version !== input.version)
    fail(409, 'Revisa la recepción final vigente.');
  const result = await db.query<{ product_id: string; quantity: number }>(
    `INSERT INTO logistics.replacements(receipt_id,product_id,quantity,reason,created_by)
    SELECT r.receipt_id,r.product_id,
      r.damaged+r.wrong+greatest(r.missing-greatest(d.returned+d.lost-r.excluded_before,0),0),$2,$3
    FROM logistics.receipt_lines r JOIN logistics.dispatch_lines d USING(dispatch_id,product_id)
    WHERE r.receipt_id=$1 AND r.damaged+r.wrong+greatest(r.missing-greatest(d.returned+d.lost-r.excluded_before,0),0)>0
    ON CONFLICT DO NOTHING RETURNING product_id,quantity`,
    [id, input.reason, actor.id],
  );
  if (!result.rows.length)
    fail(409, 'La discrepancia ya está conciliada o su reposición fue autorizada.');
  await db.query('UPDATE logistics.receipts SET version=version+1 WHERE id=$1', [id]);
  await audit(db, actor, 'REPOSICION_AUTORIZADA', id, {
    requestId: assignment.request_id,
    publicCategory: 'incidencias',
    data: {
      reason: input.reason,
      lines: result.rows.map((line) => ({ productId: line.product_id, quantity: line.quantity })),
    },
  });
  return { id, version: receipt.version + 1 };
}
