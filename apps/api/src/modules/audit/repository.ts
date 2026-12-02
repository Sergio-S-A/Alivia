import { createHash } from 'node:crypto';
import { fail, type Queryable, type PoolClient } from '../../infra/database.ts';
import type { Actor } from '../identity/permissions.ts';

export type PublicCategory = 'solicitudes' | 'aportes' | 'traslados' | 'entregas' | 'incidencias';
export async function audit(
  db: Queryable,
  actor: Actor | null,
  type: string,
  entityId: string,
  options: {
    requestId?: string;
    publicCategory?: PublicCategory;
    data?: object;
    organizationId?: string;
  } = {},
) {
  await db.query(
    `INSERT INTO audit.events
    (actor_id,actor_role,organization_id,event_type,entity_id,request_id,public_category,data)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      actor?.id ?? null,
      actor?.role ?? 'SYSTEM',
      options.organizationId ?? actor?.organizationId ?? null,
      type,
      entityId,
      options.requestId ?? null,
      options.publicCategory ?? null,
      options.data ?? {},
    ],
  );
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

export async function idempotent<T extends object>(
  db: PoolClient,
  actor: Actor,
  key: string,
  input: object,
  execute: () => Promise<T>,
) {
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(canonical(input)))
    .digest('hex');
  await db.query(
    'INSERT INTO audit.idempotency(key,actor_id,fingerprint) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
    [key, actor.id, fingerprint],
  );
  const {
    rows: [row],
  } = await db.query<{ actor_id: string; fingerprint: string; response: T | null }>(
    'SELECT actor_id,fingerprint,response FROM audit.idempotency WHERE key=$1 FOR UPDATE',
    [key],
  );
  if (row.actor_id !== actor.id) fail(403, 'La referencia pertenece a otro envío.');
  if (row.fingerprint !== fingerprint) fail(409, 'La referencia ya corresponde a otra operación.');
  if (row.response) return row.response;
  const response = await execute();
  await db.query('UPDATE audit.idempotency SET response=$2 WHERE key=$1', [key, response]);
  return response;
}
