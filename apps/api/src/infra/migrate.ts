import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';
import { transaction, type Pool, type PoolClient } from './database.ts';
import { isPointWithinDistrict, seedCatalog } from '../modules/territory/repository.ts';

const migrations = new URL('../../migrations/', import.meta.url);

// The old six-character links were derived from UUIDs, never persisted.
// Backfill once, in bounded batches. A collision must abort rather than redirect to another case.
async function preserveShortCodes(db: PoolClient, kind: 'request' | 'dispatch') {
  const table = kind === 'request' ? 'requests' : 'dispatches';
  let after = '';
  for (;;) {
    const { rows } = await db.query<{ id: string; public_code: string }>(
      `SELECT id, public_code FROM logistics.${table} WHERE public_code > $1 ORDER BY public_code LIMIT 1000`,
      [after],
    );
    if (!rows.length) return;
    await db.query(
      `INSERT INTO logistics.public_code_aliases(alias, ${kind}_code)
       SELECT * FROM unnest($1::text[], $2::text[])`,
      [rows.map((row) => publicTrackingCode(kind, row.id)), rows.map((row) => row.public_code)],
    );
    after = rows[rows.length - 1].public_code;
  }
}

async function backfillPointWithinReference(
  db: PoolClient,
  table: 'org.organizations' | 'org.admissions',
) {
  const { rows } = await db.query<{
    id: string;
    district_code: string;
    latitude: number;
    longitude: number;
  }>(
    `SELECT id, district_code, latitude, longitude
     FROM ${table}
     WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND point_within_reference IS NULL
     ORDER BY district_code, id`,
  );
  if (!rows.length) return;
  const ids: string[] = [];
  const flags: boolean[] = [];
  for (const row of rows) {
    const within = isPointWithinDistrict(row.district_code, row.latitude, row.longitude);
    if (typeof within === 'boolean') {
      ids.push(row.id);
      flags.push(within);
    }
  }
  if (!ids.length) return;
  await db.query(
    `UPDATE ${table} AS t
     SET point_within_reference = v.within
     FROM unnest($1::uuid[], $2::boolean[]) AS v(id, within)
     WHERE t.id = v.id`,
    [ids, flags],
  );
}

export async function migrate(pool: Pool) {
  await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(16223301)');
    const {
      rows: [server],
    } = await db.query<{ version: number }>(
      "SELECT current_setting('server_version_num')::int AS version",
    );
    if (Math.floor(server.version / 10000) < 16)
      throw new Error('Alivía requiere PostgreSQL 16 o superior.');
    await db.query(`CREATE TABLE IF NOT EXISTS public.alivia_migrations
      (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    let capturedOriginals = false;
    for (const name of (await readdir(migrations))
      .filter((file) => /^\d{4}_[a-z_]+\.sql$/.test(file))
      .sort()) {
      const source = await readFile(new URL(name, migrations), 'utf8');
      const checksum = createHash('sha256').update(source).digest('hex');
      const {
        rows: [applied],
      } = await db.query<{ checksum: string }>(
        'SELECT checksum FROM public.alivia_migrations WHERE name=$1',
        [name],
      );
      if (applied && applied.checksum !== checksum)
        throw new Error(`La migración ${name} difiere de la versión aplicada.`);
      if (applied) continue;
      if (name === '0012_sequential_public_codes.sql') {
        // 0012 rewrites the original random ALV codes. Capture them in this transaction.
        await db.query('LOCK TABLE logistics.requests IN SHARE ROW EXCLUSIVE MODE');
        await db.query(`CREATE TEMP TABLE original_request_codes ON COMMIT DROP AS
          SELECT id, public_code FROM logistics.requests`);
        capturedOriginals = true;
      }
      await db.query(source);
      if (name === '0013_public_code_aliases.sql') {
        if (capturedOriginals) {
          await db.query(`INSERT INTO logistics.public_code_aliases(alias, request_code)
            SELECT old.public_code, r.public_code FROM original_request_codes old
            JOIN logistics.requests r USING(id) WHERE old.public_code ~ '^ALV-[A-F0-9]{32}$'`);
        }
        await preserveShortCodes(db, 'request');
        await preserveShortCodes(db, 'dispatch');
      }
      if (name === '0015_national_scale.sql') {
        await backfillPointWithinReference(db, 'org.organizations');
        await backfillPointWithinReference(db, 'org.admissions');
      }
      await db.query('INSERT INTO public.alivia_migrations(name,checksum) VALUES ($1,$2)', [
        name,
        checksum,
      ]);
    }
    await seedCatalog(db);
  });
}
