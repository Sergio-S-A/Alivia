import pg from 'pg';
import type { Pool, PoolClient, QueryResultRow } from 'pg';

export type { Pool, PoolClient };
export type Queryable = Pool | PoolClient;

export function connect(connectionString: string) {
  return new pg.Pool({
    connectionString,
    max: 12,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    lock_timeout: 5000,
    idle_in_transaction_session_timeout: 15000,
  });
}

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

export async function required<T extends QueryResultRow>(
  db: Queryable,
  sql: string,
  values: unknown[],
  message = 'Recurso no disponible.',
): Promise<T> {
  const result = await db.query<T>(sql, values);
  if (!result.rows[0]) fail(404, message);
  return result.rows[0];
}

export class ApiError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}
export function fail(status: number, message: string): never {
  throw new ApiError(status, message);
}

export async function readPage<T extends QueryResultRow>(
  db: Queryable,
  page: { page: number; pageSize: number },
  specific: { sql: string; order: string; values?: unknown[] },
) {
  const values = specific.values ?? [];
  const { rows } = await db.query<{ items: T[]; total: number }>(
    `WITH filtered AS (${specific.sql}),
        paged AS (SELECT * FROM filtered ORDER BY ${specific.order}
          LIMIT $${values.length + 1} OFFSET $${values.length + 2})
      SELECT (SELECT count(*)::int FROM filtered) AS total,
             coalesce((SELECT jsonb_agg(to_jsonb(paged) ORDER BY ${specific.order}) FROM paged), '[]'::jsonb) AS items`,
    [...values, page.pageSize, (page.page - 1) * page.pageSize],
  );
  return { ...page, ...rows[0] };
}
