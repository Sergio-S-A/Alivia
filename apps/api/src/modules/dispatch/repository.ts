import type { z } from 'zod';
import type {
  arrive,
  claim,
  finalizeReturn,
  incident,
  offerHandoff,
  requestReturn,
  resume,
  verifyRoute,
  withdraw,
} from '@alivia/contracts/api';
import { audit } from '../audit/repository.ts';
import { need, type Actor } from '../identity/permissions.ts';
import {
  assignmentLines,
  ensureReservation,
  lockAssignment,
  releaseCommitment,
  returnToWarehouse,
  withdrawLots,
  type Assignment,
} from '../inventory/repository.ts';
import { fail, required, type PoolClient, type Queryable } from '../../infra/database.ts';

export interface DispatchRow {
  id: string;
  assignment_id: string;
  brigade_id: string;
  version: number;
  state: string;
  withdrawn_at: Date | null;
  arrived_at: Date | null;
  verified_at: Date | null;
  verified_available: boolean | null;
  accepted_by: string | null;
}
export interface DispatchLine {
  product_id: string;
  sent: number;
  returned: number;
  lost: number;
  accounted: number;
  missing: number;
  excluded_before: number;
  replacement: boolean;
}
const closed = ['DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE', 'CANCELADO'];

export async function dispatchRecord(db: Queryable, id: string) {
  return required<DispatchRow>(
    db,
    'SELECT * FROM logistics.dispatches WHERE id=$1',
    [id],
    'Traslado no disponible.',
  );
}

export async function lockDispatch(db: PoolClient, id: string) {
  const current = await dispatchRecord(db, id);
  const assignment = await lockAssignment(db, current.assignment_id);
  const row = await required<DispatchRow>(
    db,
    'SELECT * FROM logistics.dispatches WHERE id=$1 FOR UPDATE',
    [id],
  );
  return { row, assignment };
}

export async function dispatchLines(db: Queryable, id: string) {
  return (
    await db.query<DispatchLine>(
      `SELECT l.product_id,l.sent,l.returned,l.lost,
    coalesce(r.conforming+r.damaged+r.wrong,0) AS accounted,coalesce(r.missing,0) AS missing,
    coalesce(r.excluded_before,0) AS excluded_before,p.receipt_id IS NOT NULL AS replacement
    FROM logistics.dispatch_lines l LEFT JOIN logistics.receipt_lines r USING (dispatch_id,product_id)
    LEFT JOIN logistics.replacements p ON p.receipt_id=r.receipt_id AND p.product_id=l.product_id
    WHERE l.dispatch_id=$1 ORDER BY l.product_id`,
      [id],
    )
  ).rows;
}

async function brigadeDispatch(db: PoolClient, actor: Actor, id: string, version: number) {
  const brigadeId = need(actor, 'BRI', 'transfers');
  const context = await lockDispatch(db, id);
  if (context.row.brigade_id !== brigadeId) fail(404, 'Traslado no disponible para esta brigada.');
  if (!context.row.accepted_by && !context.row.withdrawn_at)
    fail(409, 'Tu brigada debe asumir la entrega antes de operarla.');
  checkVersion(context.row, version);
  return context;
}

function checkVersion(row: DispatchRow, version: number) {
  if (row.version !== version) fail(409, 'El traslado cambió. Actualiza su versión.');
}
async function dispatchEvent(
  db: PoolClient,
  actor: Actor,
  row: DispatchRow,
  a: Assignment,
  type: string,
  data?: object,
  category: 'traslados' | 'incidencias' = 'traslados',
) {
  await audit(db, actor, type, row.id, { requestId: a.request_id, publicCategory: category, data });
  return { id: row.id, version: row.version + 1 };
}

export async function claimDispatch(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof claim>,
) {
  const brigadeId = need(actor, 'BRI', 'transfers');
  const assignment = await lockAssignment(db, id);
  if (assignment.state !== 'PREPARADA' || assignment.version !== input.version)
    fail(409, 'La carga ya no está disponible con esta versión.');
  await ensureReservation(db, assignment);
  const result = await required<{ id: string; version: number; code: string }>(
    db,
    `INSERT INTO logistics.dispatches AS d(assignment_id,brigade_id,accepted_by)
    VALUES ($1,$2,$3) ON CONFLICT (assignment_id) DO UPDATE SET
      brigade_id=excluded.brigade_id,accepted_by=excluded.accepted_by,verified_at=NULL,
      verified_available=NULL,verified_source=NULL,verified_location=NULL,version=d.version+1
    WHERE d.accepted_by IS NULL AND d.withdrawn_at IS NULL RETURNING id,version,public_code AS code`,
    [id, brigadeId, actor.id],
  );
  await db.query(
    `INSERT INTO logistics.dispatch_lines(dispatch_id,assignment_id,product_id)
    SELECT $1,assignment_id,product_id FROM logistics.assignment_lines WHERE assignment_id=$2 AND quantity>released
    ON CONFLICT (dispatch_id,product_id) DO NOTHING`,
    [result.id, id],
  );
  await db.query("UPDATE logistics.assignments SET state='ASUMIDA',version=version+1 WHERE id=$1", [
    id,
  ]);
  await audit(db, actor, 'TRASLADO_ASUMIDO', result.id, {
    requestId: assignment.request_id,
    publicCategory: 'traslados',
  });
  return result;
}

export async function verifyDispatchRoute(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof verifyRoute>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (closed.includes(row.state) || row.arrived_at)
    fail(409, 'El traslado ya no admite verificación.');
  await db.query(
    `UPDATE logistics.dispatches SET verified_at=now(),verified_available=$2,verified_source=$3,verified_location=$4,
    version=version+1 WHERE id=$1`,
    [id, input.available, input.source, input.location],
  );
  return dispatchEvent(db, actor, row, assignment, 'RUTA_VERIFICADA', input);
}

function recentRoute(row: DispatchRow) {
  return (
    row.verified_available === true &&
    row.verified_at &&
    Date.now() - row.verified_at.getTime() <= 60 * 60_000
  );
}

export async function withdrawDispatch(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof withdraw>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (row.state !== 'AUTORIZADO' || row.withdrawn_at)
    fail(409, 'El traslado ya no admite un retiro.');
  if (!input.complete && (!input.reason || !input.lines?.length))
    fail(422, 'Indica productos y el motivo de un retiro parcial o imposible.');
  const requested = new Map(input.lines?.map((l) => [l.productId, l.quantity]) ?? []);
  const prepared = await assignmentLines(db, assignment.id);
  const movingGoods = input.complete || [...requested.values()].some((n) => n > 0);
  if (movingGoods && !assignment.prepared_at)
    fail(409, 'La ONG debe confirmar la preparación de la carga.');
  if (movingGoods && !recentRoute(row))
    fail(409, 'Comprueba la transitabilidad actual antes de retirar.');
  if (
    input.complete &&
    input.lines &&
    (input.lines.length !== prepared.filter((l) => l.quantity > l.released).length ||
      prepared.some((l) => (requested.get(l.product_id) ?? 0) !== l.quantity - l.released))
  )
    fail(422, 'La carga completa debe coincidir con la reserva.');
  const sent = await withdrawLots(db, assignment, requested, input.complete);
  const moving = [...sent.values()].some((v) => v > 0);
  for (const [productId, quantity] of sent) {
    await db.query(
      'UPDATE logistics.dispatch_lines SET sent=$3 WHERE dispatch_id=$1 AND product_id=$2',
      [id, productId, quantity],
    );
  }
  await db.query(
    'UPDATE logistics.dispatches SET state=$2,withdrawn_at=CASE WHEN $3 THEN now() END,version=version+1 WHERE id=$1',
    [id, moving ? 'EN_TRANSITO' : 'RETIRO_IMPOSIBLE', moving],
  );
  await db.query('UPDATE logistics.assignments SET state=$2,version=version+1 WHERE id=$1', [
    assignment.id,
    moving ? 'EN_ENTREGA' : 'LIBERADA',
  ]);
  const partial =
    moving && prepared.some((l) => (sent.get(l.product_id) ?? 0) < l.quantity - l.released);
  return dispatchEvent(
    db,
    actor,
    row,
    assignment,
    moving ? 'RETIRO_REGISTRADO' : 'RETIRO_IMPOSIBLE',
    { sent: Object.fromEntries(sent), reason: input.reason, partial },
    moving ? 'traslados' : 'incidencias',
  );
}

export async function registerArrival(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof arrive>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (!row.withdrawn_at || row.state !== 'EN_TRANSITO')
    fail(409, 'Registra la llegada después de retirar y reanudar la marcha.');
  await db.query(
    "UPDATE logistics.dispatches SET state='LLEGADA_REGISTRADA',arrived_at=now(),version=version+1 WHERE id=$1",
    [id],
  );
  return dispatchEvent(db, actor, row, assignment, 'LLEGADA_REGISTRADA', {
    location: input.location,
  });
}

export async function reportIncident(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof incident>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (closed.includes(row.state)) fail(409, 'El traslado ya está cerrado.');
  const { rows: finalReceipt } = await db.query(
    'SELECT 1 FROM logistics.receipts WHERE dispatch_id=$1 AND final LIMIT 1',
    [id],
  );
  if (finalReceipt.length) fail(409, 'El traslado ya tiene recepción final confirmada.');
  const pause = ['EN_TRANSITO', 'AUTORIZADO'].includes(row.state);
  await db.query(
    `UPDATE logistics.dispatches SET state=CASE WHEN $2 THEN 'INTERRUMPIDO' ELSE state END,
    verified_at=CASE WHEN $2 THEN NULL ELSE verified_at END,version=version+1 WHERE id=$1`,
    [id, pause],
  );
  return dispatchEvent(db, actor, row, assignment, 'INCIDENCIA_REGISTRADA', input, 'incidencias');
}

export async function resumeDispatch(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof resume>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (row.state !== 'INTERRUMPIDO' || !recentRoute(row))
    fail(409, 'Comprueba de nuevo la vía antes de reanudar.');
  await db.query('UPDATE logistics.dispatches SET state=$2,version=version+1 WHERE id=$1', [
    id,
    row.arrived_at ? 'LLEGADA_REGISTRADA' : row.withdrawn_at ? 'EN_TRANSITO' : 'AUTORIZADO',
  ]);
  return dispatchEvent(db, actor, row, assignment, 'TRASLADO_REANUDADO', input);
}

function remaining(line: DispatchLine) {
  return line.sent - line.returned - line.lost - line.accounted;
}

export async function offerTransfer(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof offerHandoff>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (
    !row.withdrawn_at ||
    closed.includes(row.state) ||
    input.brigadeId === row.brigade_id ||
    !(await dispatchLines(db, id)).some((l) => remaining(l) > 0)
  )
    fail(409, 'Selecciona otra brigada mientras quede carga bajo custodia.');
  await required(
    db,
    `SELECT id FROM org.organizations WHERE id=$1 AND kind='BRI' AND active FOR SHARE`,
    [input.brigadeId],
    'Brigada no habilitada.',
  );
  await db.query(
    `INSERT INTO logistics.handoffs(dispatch_id,from_brigade,to_brigade,reason,location) VALUES ($1,$2,$3,$4,$5)`,
    [id, row.brigade_id, input.brigadeId, input.reason, input.location],
  );
  await db.query('UPDATE logistics.dispatches SET version=version+1 WHERE id=$1', [id]);
  return dispatchEvent(db, actor, row, assignment, 'TRANSFERENCIA_OFRECIDA', input);
}

export async function acceptTransfer(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof resume>,
) {
  const brigadeId = need(actor, 'BRI', 'transfers');
  const { row, assignment } = await lockDispatch(db, id);
  checkVersion(row, input.version);
  const handoff = await required<{ id: string; to_brigade: string; from_brigade: string }>(
    db,
    `SELECT id,to_brigade,from_brigade
    FROM logistics.handoffs WHERE dispatch_id=$1 AND accepted_by IS NULL`,
    [id],
    'Transferencia no disponible.',
  );
  if (handoff.to_brigade !== brigadeId) fail(404, 'Transferencia no disponible para tu brigada.');
  if (
    closed.includes(row.state) ||
    handoff.from_brigade !== row.brigade_id ||
    !(await dispatchLines(db, id)).some((l) => remaining(l) > 0)
  )
    fail(409, 'Ya no hay una custodia que transferir.');
  await db.query('UPDATE logistics.handoffs SET accepted_by=$2 WHERE id=$1', [
    handoff.id,
    actor.id,
  ]);
  await db.query(
    `UPDATE logistics.dispatches SET brigade_id=$2,verified_at=NULL,verified_available=NULL,version=version+1 WHERE id=$1`,
    [id, brigadeId],
  );
  return dispatchEvent(db, actor, row, assignment, 'CUSTODIA_TRANSFERIDA', input);
}

interface ReturnLine {
  product_id: string;
  quantity: number;
}
function countRelease(line: DispatchLine, quantity: number) {
  const overlap = line.replacement
    ? Math.min(
        quantity,
        Math.max(0, line.missing - Math.max(0, line.returned + line.lost - line.excluded_before)),
      )
    : 0;
  return quantity - overlap;
}

function ensureInCustody(lines: DispatchLine[], proposed: ReturnLine[]) {
  for (const value of proposed) {
    const line = lines.find((l) => l.product_id === value.product_id);
    if (!line || value.quantity > remaining(line))
      fail(409, 'La cantidad supera la carga bajo custodia.');
  }
}

export async function askReturn(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof requestReturn>,
) {
  const { row, assignment } = await brigadeDispatch(db, actor, id, input.version);
  if (!row.withdrawn_at || closed.includes(row.state))
    fail(409, 'El traslado no admite devolución.');
  const lines = input.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity }));
  ensureInCustody(await dispatchLines(db, id), lines);
  const { id: returnId } = await required<{ id: string }>(
    db,
    `INSERT INTO logistics.returns(dispatch_id,reason,location,requested_by)
    VALUES ($1,$2,$3,$4) RETURNING id`,
    [id, input.reason, input.location, actor.id],
  );
  await db.query(
    `INSERT INTO logistics.return_lines(return_id,dispatch_id,product_id,quantity)
    SELECT $1,$2,product_id,quantity FROM jsonb_to_recordset($3) AS x(product_id text,quantity int)`,
    [returnId, id, JSON.stringify(lines)],
  );
  await db.query('UPDATE logistics.dispatches SET version=version+1 WHERE id=$1', [id]);
  return {
    ...(await dispatchEvent(
      db,
      actor,
      row,
      assignment,
      'DEVOLUCION_SOLICITADA',
      input,
      'incidencias',
    )),
    returnId,
  };
}

async function closeCustody(
  db: PoolClient,
  row: DispatchRow,
  assignment: Assignment,
  state: 'DEVUELTO' | 'CONCILIADO',
) {
  const resolved = (await dispatchLines(db, row.id)).every((l) => remaining(l) === 0);
  const receipt = await db.query<{ final: boolean }>(
    'SELECT final FROM logistics.receipts WHERE dispatch_id=$1',
    [row.id],
  );
  const close = resolved && (!receipt.rows[0] || receipt.rows[0].final);
  await db.query('UPDATE logistics.dispatches SET state=$2,version=version+1 WHERE id=$1', [
    row.id,
    close ? state : row.state,
  ]);
  if (close)
    await db.query(
      "UPDATE logistics.assignments SET state='CON_INCIDENCIA',version=version+1 WHERE id=$1",
      [assignment.id],
    );
}

export async function acceptReturn(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof finalizeReturn>,
) {
  const ngoId = need(actor, 'ONG', 'deliveries');
  const { row, assignment } = await lockDispatch(db, id);
  if (assignment.ngo_id !== ngoId) fail(404, 'Traslado no disponible para tu ONG.');
  checkVersion(row, input.version);
  if (!row.withdrawn_at || closed.includes(row.state))
    fail(409, 'El traslado no admite devoluciones.');
  await required(
    db,
    'SELECT id FROM logistics.returns WHERE id=$1 AND dispatch_id=$2 AND accepted_by IS NULL FOR UPDATE',
    [input.returnId, id],
    'Devolución pendiente no disponible.',
  );
  const { rows: lines } = await db.query<ReturnLine>(
    'SELECT product_id,quantity FROM logistics.return_lines WHERE return_id=$1',
    [input.returnId],
  );
  const custody = await dispatchLines(db, id);
  ensureInCustody(custody, lines);
  for (const line of lines) {
    await db.query(
      'UPDATE logistics.dispatch_lines SET returned=returned+$3 WHERE dispatch_id=$1 AND product_id=$2',
      [id, line.product_id, line.quantity],
    );
    await releaseCommitment(
      db,
      assignment.id,
      line.product_id,
      countRelease(
        custody.find((v) => v.product_id === line.product_id)!,
        line.quantity,
      ),
    );
  }
  await returnToWarehouse(db, assignment, lines);
  await db.query('UPDATE logistics.returns SET accepted_by=$2 WHERE id=$1', [
    input.returnId,
    actor.id,
  ]);
  await closeCustody(db, row, assignment, 'DEVUELTO');
  return dispatchEvent(
    db,
    actor,
    row,
    assignment,
    'DEVOLUCION_CONFIRMADA',
    {
      ...input,
      lines: lines.map((line) => ({ productId: line.product_id, quantity: line.quantity })),
    },
    'incidencias',
  );
}

export async function recordLoss(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof requestReturn>,
) {
  const ngoId = need(actor, 'ONG', 'deliveries');
  const { row, assignment } = await lockDispatch(db, id);
  if (assignment.ngo_id !== ngoId) fail(404, 'Traslado no disponible para tu ONG.');
  checkVersion(row, input.version);
  if (!row.withdrawn_at || closed.includes(row.state))
    fail(409, 'El traslado no admite conciliación de pérdidas.');
  const lines = input.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity }));
  const custody = await dispatchLines(db, id);
  ensureInCustody(custody, lines);
  for (const line of lines) {
    await db.query(
      'UPDATE logistics.dispatch_lines SET lost=lost+$3 WHERE dispatch_id=$1 AND product_id=$2',
      [id, line.product_id, line.quantity],
    );
    await releaseCommitment(
      db,
      assignment.id,
      line.product_id,
      countRelease(
        custody.find((v) => v.product_id === line.product_id)!,
        line.quantity,
      ),
    );
  }
  await closeCustody(db, row, assignment, 'CONCILIADO');
  return dispatchEvent(db, actor, row, assignment, 'PERDIDA_CONCILIADA', input, 'incidencias');
}
