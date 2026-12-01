import type { z } from 'zod';
import {
  maxAllowedContribution,
  type addStock,
  type addStockBatch,
  type commitSupport,
  type editStock,
  type prepare,
  type reservation,
  type stockCap,
} from '@alivia/contracts/api';
import { audit } from '../audit/repository.ts';
import { need, type Actor } from '../identity/permissions.ts';
import { organization, usePlace } from '../organizations/repository.ts';
import { requestBalance, requestRecord, requireOpenDemand } from '../requests/repository.ts';
import { fail, required, type PoolClient, type Queryable } from '../../infra/database.ts';

export interface Assignment {
  id: string;
  request_id: string;
  ngo_id: string;
  warehouse_id: string;
  version: number;
  state: string;
  prepared_at: Date | null;
}
export interface AssignmentLine {
  product_id: string;
  quantity: number;
  released: number;
  direct_quantity: number;
}
interface AvailableLot {
  id: string;
  available: number;
}
interface Allocation {
  lot_id: string;
  product_id: string;
  available: number;
  usable: boolean;
}
interface Replacement {
  receipt_id: string;
  available: number;
}
const today = "(now() AT TIME ZONE 'UTC')::date";

export async function addLot(db: PoolClient, actor: Actor, input: z.infer<typeof addStock>) {
  const ngoId = need(actor, 'ONG', 'inventory');
  const warehouse = await usePlace(db, input.warehouseId, ngoId, true);
  if (!warehouse.active) fail(409, 'Selecciona un almacén habilitado.');
  const product = await required<{ expires: boolean; valid_date: boolean }>(
    db,
    `SELECT expires, $2::date>${today} AS valid_date FROM logistics.products WHERE id=$1`,
    [input.productId, input.expiry],
    'Producto no disponible.',
  );
  if ((product.expires && !product.valid_date) || (!product.expires && input.expiry))
    fail(422, 'Indica un vencimiento futuro para los productos perecibles.');
  const row = await required<{ id: string; version: number }>(
    db,
    `INSERT INTO logistics.lots(ngo_id,warehouse_id,product_id,batch,expiry,physical)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,version`,
    [ngoId, input.warehouseId, input.productId, input.batch, input.expiry, input.quantity],
  );
  await audit(db, actor, 'INGRESO_INVENTARIO', row.id, {
    data: { productId: input.productId, quantity: input.quantity },
  });
  return row;
}

export async function addLots(db: PoolClient, actor: Actor, input: z.infer<typeof addStockBatch>) {
  const created: { id: string; version: number }[] = [];
  for (const item of input.items) {
    created.push(
      await addLot(db, actor, {
        warehouseId: input.warehouseId,
        productId: item.productId,
        quantity: item.quantity,
        batch: 'Sin lote',
        expiry: item.expiry,
      }),
    );
  }
  return { id: created[0].id, count: created.length };
}

export async function updateLot(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof editStock>,
) {
  const ngoId = need(actor, 'ONG', 'inventory');
  const lot = await required<{
    reserved: number;
    physical: number;
    condition: string;
    version: number;
    expiry: string | null;
    expires: boolean;
  }>(
    db,
    `SELECT l.reserved,l.physical,l.condition,l.version,l.expiry::text,p.expires
      FROM logistics.lots l JOIN logistics.products p ON p.id=l.product_id
      WHERE l.id=$1 AND l.ngo_id=$2 FOR UPDATE OF l`,
    [id, ngoId],
  );
  if (lot.version !== input.version) fail(409, 'El lote cambió. Actualiza su versión.');
  const physical = input.physical ?? lot.physical;
  if (physical < lot.reserved)
    fail(
      409,
      'La cantidad física no puede quedar por debajo de la reserva. Concilia primero las reservas afectadas.',
    );
  const expiry = input.expiry === undefined ? lot.expiry : input.expiry;
  if (
    (input.expiry !== undefined || input.condition === 'APTO') &&
    (lot.expires ? !expiry || expiry <= new Date().toISOString().slice(0, 10) : Boolean(expiry))
  )
    fail(422, 'Indica un vencimiento futuro para el lote perecible.');
  const updated = await required<{ id: string; version: number }>(
    db,
    'UPDATE logistics.lots SET physical=$2,condition=$3,expiry=$4 WHERE id=$1 RETURNING id,version',
    [id, physical, input.condition ?? lot.condition, expiry],
  );
  await audit(db, actor, 'LOTE_ACTUALIZADO', id, {
    data: {
      before: lot.physical,
      after: physical,
      condition: input.condition ?? lot.condition,
      reason: input.reason,
    },
  });
  return updated;
}

async function lockCap(db: PoolClient, ngoId: string, productId: string) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,16223304))', [
    ngoId + ':' + productId,
  ]);
}

export async function setCap(db: PoolClient, actor: Actor, input: z.infer<typeof stockCap>) {
  const ngoId = need(actor, 'ONG', 'inventory');
  await lockCap(db, ngoId, input.productId);
  await required(
    db,
    'SELECT id FROM logistics.products WHERE id=$1',
    [input.productId],
    'Producto no disponible.',
  );
  if (input.maxQuantity === null)
    await db.query('DELETE FROM logistics.caps WHERE ngo_id=$1 AND product_id=$2', [
      ngoId,
      input.productId,
    ]);
  else
    await db.query(
      `INSERT INTO logistics.caps (ngo_id,product_id,max_quantity) VALUES ($1,$2,$3)
    ON CONFLICT (ngo_id,product_id) DO UPDATE SET max_quantity=excluded.max_quantity`,
      [ngoId, input.productId, input.maxQuantity],
    );
  await audit(db, actor, 'TOPE_ACTUALIZADO', ngoId, { data: input });
  return { id: ngoId };
}

export async function assignmentRecord(db: Queryable, id: string) {
  return required<Assignment>(
    db,
    'SELECT id,request_id,ngo_id,warehouse_id,version,state,prepared_at FROM logistics.assignments WHERE id=$1',
    [id],
    'Aporte no disponible.',
  );
}

export async function lockAssignment(db: PoolClient, id: string) {
  const current = await assignmentRecord(db, id);
  const request = await requestRecord(db, current.request_id, true);
  if (request.legacy_case_state === 'FINALIZADA')
    fail(409, 'El expediente histórico está cerrado.');
  return required<Assignment>(
    db,
    'SELECT id,request_id,ngo_id,warehouse_id,version,state,prepared_at FROM logistics.assignments WHERE id=$1 FOR UPDATE',
    [id],
    'Aporte no disponible.',
  );
}

export async function assignmentLines(db: Queryable, id: string) {
  return (
    await db.query<AssignmentLine>(
      'SELECT product_id,quantity,released,direct_quantity FROM logistics.assignment_lines WHERE assignment_id=$1 ORDER BY product_id',
      [id],
    )
  ).rows;
}

async function reserveLots(
  db: PoolClient,
  assignment: { id: string; warehouse_id: string },
  productId: string,
  quantity: number,
  allowPartial = false,
) {
  const { rows } = await db.query<AvailableLot>(
    `SELECT id,physical-reserved AS available FROM logistics.lots
    WHERE warehouse_id=$1 AND product_id=$2 AND condition='APTO' AND physical>reserved AND (expiry IS NULL OR expiry>${today})
    ORDER BY expiry NULLS LAST,created_at,id FOR UPDATE`,
    [assignment.warehouse_id, productId],
  );
  const totalAvailable = rows.reduce((n, lot) => n + lot.available, 0);
  if (!allowPartial && totalAvailable < quantity)
    fail(409, 'No hay stock apto suficiente en el almacén.');
  let pending = Math.min(quantity, totalAvailable);
  const reserved = pending;
  for (const lot of rows) {
    if (!pending) break;
    const take = Math.min(pending, lot.available);
    await db.query('UPDATE logistics.lots SET reserved=reserved+$2 WHERE id=$1', [lot.id, take]);
    await db.query(
      `INSERT INTO logistics.allocations(assignment_id,warehouse_id,product_id,lot_id,quantity) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (assignment_id,lot_id) DO UPDATE SET quantity=allocations.quantity+excluded.quantity`,
      [assignment.id, assignment.warehouse_id, productId, lot.id, take],
    );
    pending -= take;
  }
  return reserved;
}

async function reserveReplacement(
  db: PoolClient,
  requestId: string,
  id: string,
  productId: string,
  quantity: number,
) {
  const { rows } = await db.query<Replacement>(
    `SELECT r.receipt_id,r.quantity-r.reserved AS available FROM logistics.replacements r
    JOIN logistics.receipts x ON x.id=r.receipt_id JOIN logistics.dispatches d ON d.id=x.dispatch_id
    JOIN logistics.assignments a ON a.id=d.assignment_id
    WHERE a.request_id=$1 AND r.product_id=$2 AND r.reserved<r.quantity ORDER BY r.created_at,r.receipt_id`,
    [requestId, productId],
  );
  for (const row of rows) {
    if (!quantity) break;
    const amount = Math.min(quantity, row.available);
    await db.query(
      'UPDATE logistics.replacements SET reserved=reserved+$3 WHERE receipt_id=$1 AND product_id=$2',
      [row.receipt_id, productId, amount],
    );
    await db.query(
      'INSERT INTO logistics.replacement_allocations(assignment_id,receipt_id,product_id,quantity) VALUES ($1,$2,$3,$4)',
      [id, row.receipt_id, productId, amount],
    );
    quantity -= amount;
  }
}

export async function releaseCommitment(
  db: PoolClient,
  id: string,
  productId: string,
  quantity: number,
) {
  if (!quantity) return;
  await db.query(
    'UPDATE logistics.assignment_lines SET released=released+$3 WHERE assignment_id=$1 AND product_id=$2',
    [id, productId, quantity],
  );
  const { rows } = await db.query<Replacement>(
    `SELECT receipt_id,quantity-released AS available
    FROM logistics.replacement_allocations WHERE assignment_id=$1 AND product_id=$2 AND quantity>released ORDER BY receipt_id DESC`,
    [id, productId],
  );
  for (const row of rows) {
    if (!quantity) break;
    const amount = Math.min(quantity, row.available);
    await db.query(
      'UPDATE logistics.replacement_allocations SET released=released+$4 WHERE assignment_id=$1 AND receipt_id=$2 AND product_id=$3',
      [id, row.receipt_id, productId, amount],
    );
    await db.query(
      'UPDATE logistics.replacements SET reserved=reserved-$3 WHERE receipt_id=$1 AND product_id=$2',
      [row.receipt_id, productId, amount],
    );
    quantity -= amount;
  }
}

export async function commit(
  db: PoolClient,
  actor: Actor,
  requestId: string,
  input: z.input<typeof commitSupport>,
) {
  const ngoId = need(actor, 'ONG', 'contributions');
  const request = await requestRecord(db, requestId, true);
  requireOpenDemand(request);
  if (request.version !== input.version) fail(409, 'La solicitud cambió. Revisa su versión.');
  if (!(await organization(db, request.community_id, true)).active)
    fail(409, 'La comunidad está desactivada.');
  const warehouse = await usePlace(db, input.warehouseId, ngoId, true);
  if (!warehouse.active) fail(409, 'El almacén está desactivado.');
  const balance = await requestBalance(db, requestId);
  const assignment = await required<Assignment>(
    db,
    `INSERT INTO logistics.assignments
    (request_id,ngo_id,warehouse_id,origin_name,origin_latitude,origin_longitude,origin_reference,created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,warehouse_id,version`,
    [
      requestId,
      ngoId,
      warehouse.id,
      warehouse.name,
      warehouse.latitude,
      warehouse.longitude,
      warehouse.location_reference,
      actor.id,
    ],
  );
  for (const line of [...input.lines].sort((a, b) => a.productId.localeCompare(b.productId))) {
    const need = balance.find((row) => row.productId === line.productId);
    const maxAllowed = need ? maxAllowedContribution(need.requested, need.pending) : 0;
    if (!need || need.pending <= 0) fail(409, 'Esta necesidad ya fue cubierta.');
    if (line.quantity > maxAllowed)
      fail(
        409,
        `La cantidad supera el límite permitido (${maxAllowed}) para evitar desbalance entre comunidades.`,
      );
    await lockCap(db, ngoId, line.productId);
    const {
      rows: [cap],
    } = await db.query<{ remaining: number }>(
      `SELECT c.max_quantity
      - coalesce((SELECT sum(l.quantity-l.released) FROM logistics.assignment_lines l JOIN logistics.assignments a ON a.id=l.assignment_id
        WHERE a.ngo_id=$1 AND l.request_id=$2 AND l.product_id=$3),0)
      + coalesce((SELECT sum(r.quantity) FROM logistics.replacements r JOIN logistics.receipts x ON x.id=r.receipt_id
        JOIN logistics.dispatches d ON d.id=x.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id
        WHERE a.ngo_id=$1 AND a.request_id=$2 AND r.product_id=$3),0) AS remaining
      FROM logistics.caps c WHERE c.ngo_id=$1 AND c.product_id=$3`,
      [ngoId, requestId, line.productId],
    );
    if (cap && line.quantity > Number(cap.remaining))
      fail(409, 'La cantidad supera el tope de la ONG para la solicitud.');
    await db.query(
      `INSERT INTO logistics.assignment_lines(assignment_id,request_id,warehouse_id,product_id,quantity)
      VALUES ($1,$2,$3,$4,$5)`,
      [assignment.id, requestId, warehouse.id, line.productId, line.quantity],
    );
    const reserved = await reserveLots(
      db,
      assignment,
      line.productId,
      line.quantity,
      Boolean(input.allowDirect),
    );
    if (reserved < line.quantity) {
      await db.query(
        'UPDATE logistics.assignment_lines SET direct_quantity=$3 WHERE assignment_id=$1 AND product_id=$2',
        [assignment.id, line.productId, line.quantity - reserved],
      );
    }
    await reserveReplacement(
      db,
      requestId,
      assignment.id,
      line.productId,
      Math.min(line.quantity, need.pending),
    );
  }
  await audit(db, actor, 'APORTE_RESERVADO', assignment.id, {
    requestId,
    publicCategory: 'aportes',
    data: { lines: input.lines, direct: Boolean(input.allowDirect) },
  });
  return { id: assignment.id, version: assignment.version };
}

async function lockedAllocations(db: PoolClient, id: string) {
  return (
    await db.query<Allocation>(
      `SELECT a.lot_id,a.product_id,a.quantity-a.released-a.withdrawn AS available,
      l.condition='APTO' AND (l.expiry IS NULL OR l.expiry>${today}) AS usable
    FROM logistics.allocations a JOIN logistics.lots l ON l.id=a.lot_id
    WHERE a.assignment_id=$1 AND a.quantity>a.released+a.withdrawn
    ORDER BY a.product_id,l.expiry NULLS LAST,l.created_at,l.id FOR UPDATE OF l`,
      [id],
    )
  ).rows;
}

export async function ensureReservation(db: PoolClient, assignment: Assignment) {
  if (!(await usePlace(db, assignment.warehouse_id, assignment.ngo_id, true)).active)
    fail(409, 'El almacén está desactivado.');
  const allocations = await lockedAllocations(db, assignment.id);
  const lines = await assignmentLines(db, assignment.id);
  if (
    !lines.some((l) => l.quantity > l.released) ||
    allocations.some((a) => !a.usable) ||
    lines.some(
      (l) =>
        allocations
          .filter((a) => a.product_id === l.product_id)
          .reduce((n, a) => n + a.available, 0) !==
        Math.max(0, l.quantity - l.released - l.direct_quantity),
    )
  )
    fail(409, 'Revisa los lotes de la reserva antes de continuar.');
  return { allocations, lines };
}

export async function prepareAssignment(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof prepare>,
) {
  const ngoId = need(actor, 'ONG', 'deliveries');
  const assignment = await lockAssignment(db, id);
  if (assignment.ngo_id !== ngoId) fail(404, 'Aporte no disponible.');
  if (
    assignment.version !== input.version ||
    !(
      assignment.state === 'RESERVADA' ||
      (assignment.state === 'ASUMIDA' && !assignment.prepared_at)
    )
  )
    fail(409, 'Revisa la versión y estado del aporte.');
  await ensureReservation(db, assignment);
  await db.query(
    `UPDATE logistics.assignments SET state=CASE WHEN state='ASUMIDA' THEN 'ASUMIDA' ELSE 'PREPARADA' END,prepared_by=$2,prepared_at=now(),version=version+1 WHERE id=$1`,
    [id, actor.id],
  );
  await audit(db, actor, 'APORTE_PREPARADO', id, {
    requestId: assignment.request_id,
    publicCategory: 'aportes',
  });
  return { id, version: assignment.version + 1 };
}

export async function resolveReservation(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof reservation>,
) {
  const ngoId = need(actor, 'ONG', 'contributions');
  const assignment = await lockAssignment(db, id);
  if (assignment.ngo_id !== ngoId) fail(404, 'Aporte no disponible.');
  if (
    assignment.version !== input.version ||
    !['RESERVADA', 'PREPARADA', 'ASUMIDA'].includes(assignment.state)
  )
    fail(409, 'El aporte cambió o ya salió del almacén.');
  const allocations = await lockedAllocations(db, id);
  const lines = await assignmentLines(db, id);
  const affected = allocations.filter((a) => input.mode === 'RELEASE' || !a.usable);
  const hasDirectToRelease =
    input.mode === 'RELEASE' && lines.some((l) => l.quantity - l.released > 0);
  if (!affected.length && !hasDirectToRelease)
    fail(409, 'La reserva no tiene lotes que requieran sustitución.');
  for (const a of affected) {
    await db.query('UPDATE logistics.lots SET reserved=reserved-$2 WHERE id=$1', [
      a.lot_id,
      a.available,
    ]);
    await db.query(
      'UPDATE logistics.allocations SET released=released+$3 WHERE assignment_id=$1 AND lot_id=$2',
      [id, a.lot_id, a.available],
    );
  }
  for (const line of lines) {
    const allocatedQty = affected
      .filter((a) => a.product_id === line.product_id)
      .reduce((n, a) => n + a.available, 0);
    if (input.mode === 'RELEASE') {
      const toRelease = line.quantity - line.released;
      if (toRelease > 0) await releaseCommitment(db, id, line.product_id, toRelease);
    } else if (allocatedQty > 0) {
      await reserveLots(db, assignment, line.product_id, allocatedQty);
    }
  }
  if (assignment.state === 'ASUMIDA' && input.mode === 'RELEASE') {
    await db.query(
      "UPDATE logistics.dispatches SET state='CANCELADO',version=version+1 WHERE assignment_id=$1",
      [id],
    );
  }
  const state =
    input.mode === 'RELEASE'
      ? 'LIBERADA'
      : assignment.state === 'ASUMIDA'
        ? 'ASUMIDA'
        : 'RESERVADA';
  await db.query(
    'UPDATE logistics.assignments SET state=$2,prepared_at=NULL,prepared_by=NULL,version=version+1 WHERE id=$1',
    [id, state],
  );
  await audit(db, actor, input.mode === 'RELEASE' ? 'RESERVA_LIBERADA' : 'RESERVA_SUSTITUIDA', id, {
    requestId: assignment.request_id,
    publicCategory: 'incidencias',
    data: { reason: input.reason },
  });
  return { id, version: assignment.version + 1 };
}

export async function withdrawLots(
  db: PoolClient,
  assignment: Assignment,
  requested: Map<string, number>,
  complete: boolean,
) {
  const isPhysical = complete || [...requested.values()].some((quantity) => quantity > 0);
  const { allocations, lines } = isPhysical
    ? await ensureReservation(db, assignment)
    : {
        allocations: await lockedAllocations(db, assignment.id),
        lines: await assignmentLines(db, assignment.id),
      };
  const remaining = new Map(lines.map((line) => [line.product_id, line.quantity - line.released]));
  const send = complete
    ? remaining
    : new Map(lines.map((line) => [line.product_id, requested.get(line.product_id) ?? 0]));
  if (
    [...requested].some(
      ([productId, quantity]) =>
        !remaining.has(productId) || quantity > (remaining.get(productId) ?? 0),
    )
  )
    fail(422, 'El retiro supera la cantidad preparada.');
  const needs = new Map(send);
  for (const a of allocations) {
    const n = Math.min(needs.get(a.product_id) ?? 0, a.available),
      released = a.available - n;
    await db.query(
      'UPDATE logistics.lots SET physical=physical-$2,reserved=reserved-$3 WHERE id=$1',
      [a.lot_id, n, a.available],
    );
    await db.query(
      'UPDATE logistics.allocations SET withdrawn=withdrawn+$3,released=released+$4 WHERE assignment_id=$1 AND lot_id=$2',
      [assignment.id, a.lot_id, n, released],
    );
    needs.set(a.product_id, (needs.get(a.product_id) ?? 0) - n);
  }
  for (const [productId, value] of remaining)
    await releaseCommitment(db, assignment.id, productId, value - (send.get(productId) ?? 0));
  return send;
}

export async function returnToWarehouse(
  db: PoolClient,
  assignment: Assignment,
  lines: { product_id: string; quantity: number }[],
) {
  for (const line of lines) {
    await db.query(
      `INSERT INTO logistics.lots(ngo_id,warehouse_id,product_id,batch,condition,physical)
      VALUES ($1,$2,$3,'Devolución','CUARENTENA',$4)`,
      [assignment.ngo_id, assignment.warehouse_id, line.product_id, line.quantity],
    );
  }
}
