import type { z } from 'zod';
import type { amendRequest, createRequest } from '@alivia/contracts/api';
import { audit } from '../audit/repository.ts';
import { need, type Actor } from '../identity/permissions.ts';
import { organization, usePlace } from '../organizations/repository.ts';
import { fail, required, type PoolClient, type Queryable } from '../../infra/database.ts';

export interface RequestRow {
  id: string;
  version: number;
  community_id: string;
  public_code: string;
  destination_name: string;
  destination_latitude: number;
  destination_longitude: number;
  destination_reference: string;
  population: number | null;
  situation: string;
  justification: string;
  legacy_case_state: 'CONCILIACION' | 'FINALIZADA' | null;
}

export function requireOpenDemand(request: RequestRow) {
  if (request.legacy_case_state)
    fail(409, 'La solicitud histórica ya no admite cambios de demanda.');
}
export interface Balance {
  productId: string;
  requested: number;
  committed: number;
  received: number;
  pending: number;
}

export async function requestRecord(db: Queryable, id: string, lock = false) {
  return required<RequestRow>(
    db,
    'SELECT * FROM logistics.requests WHERE id=$1' + (lock ? ' FOR UPDATE' : ''),
    [id],
    'Solicitud no disponible.',
  );
}

export async function requestBalance(db: Queryable, id: string) {
  return (
    await db.query<Balance>(
      `SELECT product_id AS "productId",quantity AS requested,committed::int,received::int,pending::int
    FROM logistics.request_balances WHERE request_id=$1 ORDER BY product_id`,
      [id],
    )
  ).rows;
}

async function validateProducts(db: Queryable, lines: { productId: string }[]) {
  const { rows } = await db.query('SELECT id FROM logistics.products WHERE id=ANY($1)', [
    lines.map((l) => l.productId),
  ]);
  if (rows.length !== lines.length) fail(422, 'Selecciona productos del catálogo.');
}

export async function submitRequest(
  db: PoolClient,
  actor: Actor,
  input: z.infer<typeof createRequest>,
) {
  const communityId = need(actor, 'COM', 'requests');
  // Serializes duplicate checks across two devices of the same community.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,16223303))', [communityId]);
  const community = await organization(db, communityId, true);
  if (!community.active) fail(409, 'La comunidad está desactivada.');
  const place = input.centerId ? await usePlace(db, input.centerId, communityId, true) : community;
  if (!place.active || place.version !== input.destinationVersion)
    fail(409, 'El destino cambió. Confirma la ubicación actual.');
  if (place.latitude == null || place.longitude == null || !place.location_reference)
    fail(422, 'Confirma el punto de entrega.');
  await validateProducts(db, input.lines);
  const { rows: duplicates } = await db.query(
    `SELECT 1 FROM logistics.requests r JOIN logistics.request_balances l ON l.request_id=r.id
    WHERE r.community_id=$1 AND r.created_at >= now()-interval '24 hours' AND l.product_id=ANY($2)
    AND r.legacy_case_state IS NULL AND l.quantity>l.received LIMIT 1`,
    [communityId, input.lines.map((line) => line.productId)],
  );
  if (duplicates.length && !input.duplicateReason)
    fail(
      409,
      'Ya hay solicitudes recientes de esos productos. Indica por qué es una necesidad adicional.',
      { duplicateReason: 'Explica por qué necesitas presentar otra solicitud.' },
    );
  const row = await required<{ id: string; version: number; code: string }>(
    db,
    `INSERT INTO logistics.requests
    (community_id,created_by,center_id,destination_name,destination_latitude,destination_longitude,destination_reference,population,situation,justification,duplicate_reason)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,version,public_code AS code`,
    [
      communityId,
      actor.id,
      input.centerId ?? null,
      place.name,
      place.latitude,
      place.longitude,
      place.location_reference,
      input.population,
      input.situation,
      input.justification,
      input.duplicateReason ?? null,
    ],
  );
  await db.query(
    `INSERT INTO logistics.request_lines (request_id,product_id,quantity)
    SELECT $1,"productId",quantity FROM jsonb_to_recordset($2) AS x("productId" text,quantity int)`,
    [row.id, JSON.stringify(input.lines)],
  );
  await audit(db, actor, 'SOLICITUD_PRESENTADA', row.id, {
    requestId: row.id,
    publicCategory: 'solicitudes',
    data: { lines: input.lines },
  });
  return row;
}

export async function correctRequest(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof amendRequest>,
) {
  const communityId = need(actor, 'COM', 'requests');
  const row = await requestRecord(db, id, true);
  if (row.community_id !== communityId) fail(404, 'Solicitud no disponible.');
  requireOpenDemand(row);
  if (row.version !== input.version) fail(409, 'La solicitud cambió. Actualiza su versión.');
  await validateProducts(db, input.lines);
  const next = new Map(input.lines.map((l) => [l.productId, l.quantity]));
  for (const line of await requestBalance(db, id)) {
    if ((next.get(line.productId) ?? 0) < Math.max(line.committed, line.received))
      fail(409, 'La corrección reduce una cantidad ya comprometida o recibida.');
  }
  await db.query(
    `INSERT INTO logistics.request_revisions
    (request_id,version,population,situation,justification,reason,changed_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, row.version, row.population, row.situation, row.justification, input.reason, actor.id],
  );
  await db.query(
    `INSERT INTO logistics.request_revision_lines
    SELECT request_id,$2,product_id,quantity FROM logistics.request_lines WHERE request_id=$1`,
    [id, row.version],
  );
  await db.query('UPDATE logistics.request_lines SET quantity=0 WHERE request_id=$1', [id]);
  await db.query(
    `INSERT INTO logistics.request_lines (request_id,product_id,quantity)
    SELECT $1,"productId",quantity FROM jsonb_to_recordset($2) AS x("productId" text,quantity int)
    ON CONFLICT (request_id,product_id) DO UPDATE SET quantity=excluded.quantity`,
    [id, JSON.stringify(input.lines)],
  );
  await db.query(
    'UPDATE logistics.requests SET population=$2,situation=$3,justification=$4,version=version+1 WHERE id=$1',
    [id, input.population, input.situation, input.justification],
  );
  await audit(db, actor, 'SOLICITUD_CORREGIDA', id, {
    requestId: id,
    publicCategory: 'solicitudes',
    data: { version: row.version + 1 },
  });
  return { id, version: row.version + 1 };
}

export function requestProjection() {
  return `SELECT r.*, coalesce((
    SELECT jsonb_agg(jsonb_build_object('productId',b.product_id,'requested',b.quantity,'committed',b.committed,
      'received',b.received,'pending',b.pending) ORDER BY b.product_id)
    FROM logistics.request_balances b WHERE b.request_id=r.id AND b.quantity>0
  ), '[]'::jsonb) AS balance, CASE
    WHEN EXISTS (SELECT 1 FROM logistics.request_balances b WHERE b.request_id=r.id
      AND b.product_id IN ('agua','carpa') AND b.quantity>b.received) THEN 0
    WHEN EXISTS (SELECT 1 FROM logistics.request_balances b WHERE b.request_id=r.id AND b.quantity>b.received)
      THEN 1 ELSE 2 END AS priority_rank FROM logistics.requests r`;
}

export async function detailedRequest(db: Queryable, actor: Actor, id: string) {
  if (actor.role === 'PENDING') fail(403, 'Completa el alta de tu organización.');
  const row = await required<RequestRow>(
    db,
    `SELECT id,version,community_id,public_code,destination_name,destination_latitude,
    destination_longitude,destination_reference,population,situation,justification FROM logistics.requests r WHERE id=$1 AND
    ($2='ADMIN' OR $2='ONG' AND (r.legacy_case_state IS NULL AND EXISTS (SELECT 1 FROM logistics.request_balances b WHERE b.request_id=r.id AND b.pending>0)
         OR EXISTS (SELECT 1 FROM logistics.assignments a WHERE a.request_id=r.id AND a.ngo_id=$3))
      OR $2='COM' AND community_id=$3
      OR $2='BRI' AND EXISTS (SELECT 1 FROM logistics.assignments a JOIN logistics.dispatches d ON d.assignment_id=a.id
        WHERE a.request_id=r.id AND d.brigade_id=$3))`,
    [id, actor.role, actor.organizationId],
  );
  const balance = await requestBalance(db, id);
  if (actor.role === 'BRI')
    return {
      id: row.id,
      public_code: row.public_code,
      destination_name: row.destination_name,
      destination_latitude: row.destination_latitude,
      destination_longitude: row.destination_longitude,
      destination_reference: row.destination_reference,
    };
  return { ...row, balance };
}
