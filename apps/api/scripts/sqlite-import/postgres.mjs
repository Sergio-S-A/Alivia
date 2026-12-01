import { transaction } from '../../src/infra/database.ts';
import { ImportError } from './source.mjs';

const mappingVersion = 1;
const catalog = 'logistics.products';
const destinationOnly = ['identity.sessions', 'identity.invitations', 'audit.idempotency'];

function safeSqlError(table, error) {
  const code =
    typeof error.code === 'string' && /^[A-Z0-9]{5}$/.test(error.code) ? error.code : 'SQL';
  const constraint =
    typeof error.constraint === 'string' && /^[a-z0-9_]+$/.test(error.constraint)
      ? ' (' + error.constraint + ')'
      : '';
  return new ImportError(
    'PostgreSQL rechazó el mapeo de ' + table + ' · ' + code + constraint + '.',
  );
}

async function insertRows(db, table, rows) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  const selection = columns.map((column) => 'r.' + column).join(',');
  const catalogUpdate =
    table === catalog
      ? 'ON CONFLICT (id) DO UPDATE SET name=excluded.name,unit=excluded.unit,category=excluded.category,expires=excluded.expires'
      : '';
  for (let offset = 0; offset < rows.length; offset += 500) {
    try {
      await db.query(
        `INSERT INTO ${table} (${columns.join(',')})
        SELECT ${selection} FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS x(element,ordinal)
        CROSS JOIN LATERAL jsonb_populate_record(NULL::${table},x.element) r
        ORDER BY x.ordinal ${catalogUpdate}`,
        [JSON.stringify(rows.slice(offset, offset + 500))],
      );
    } catch (error) {
      throw safeSqlError(table, error);
    }
  }
}

async function hasRows(db, table) {
  const result = await db.query('SELECT EXISTS (SELECT FROM ' + table + ') AS present');
  return result.rows[0].present;
}

async function verifyRows(db, table, rows) {
  if (!rows.length) {
    if (table !== catalog && (await hasRows(db, table)))
      throw new ImportError('Hay registros adicionales en ' + table + '.');
    return;
  }
  const columns = Object.keys(rows[0]).join(',');
  const restrict = table === catalog ? ' WHERE id IN (SELECT id FROM expected)' : '';
  const result = await db.query(
    `WITH expected AS (SELECT ${columns} FROM jsonb_populate_recordset(NULL::${table},$1::jsonb)),
    actual AS (SELECT ${columns} FROM ${table}${restrict})
    SELECT EXISTS ((SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)
      UNION ALL (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)) AS different`,
    [JSON.stringify(rows)],
  );
  if (result.rows[0].different)
    throw new ImportError('Los datos de ' + table + ' difieren del respaldo.');
}

async function verifyBalances(db, plan) {
  const discrepancies = await db.query(
    `WITH sent AS (
      SELECT a.request_id,d.product_id,sum(d.sent) AS withdrawn
      FROM logistics.dispatch_lines d JOIN logistics.assignments a ON a.id=d.assignment_id
      GROUP BY a.request_id,d.product_id
    ), expected AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS e(request_id uuid,product_id text,
        requested int,committed int,withdrawn bigint,received int,pending int)
    ), actual AS (
      SELECT b.request_id,b.product_id,b.quantity,b.committed::int,coalesce(s.withdrawn,0),
        b.received::int,b.pending::int
      FROM logistics.request_balances b LEFT JOIN sent s USING(request_id,product_id) WHERE b.quantity>0
    )
    SELECT EXISTS ((SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)
      UNION ALL (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)) AS demand,
      EXISTS (
        SELECT FROM logistics.lots l LEFT JOIN logistics.allocations a ON a.lot_id=l.id
        GROUP BY l.id,l.reserved
        HAVING l.reserved<>coalesce(sum(a.quantity-a.withdrawn-a.released),0)
      ) AS reservations,
      EXISTS (
        SELECT FROM logistics.dispatch_lines l LEFT JOIN logistics.receipt_lines r USING(dispatch_id,product_id)
        JOIN jsonb_to_recordset($2::jsonb) AS c(dispatch_id uuid,product_id text,quantity int)
          USING(dispatch_id,product_id)
        WHERE c.quantity<>l.sent-l.returned-l.lost-coalesce(r.conforming+r.damaged+r.wrong,0)
      ) AS custody`,
    [JSON.stringify(plan.balances), JSON.stringify(plan.custody)],
  );
  const fields = [
    ['demand', 'saldos de solicitudes'],
    ['reservations', 'reservas de inventario'],
    ['custody', 'custodia de traslados'],
  ];
  for (const [field, label] of fields)
    if (discrepancies.rows[0][field])
      throw new ImportError('Diferencia detectada en ' + label + '.');
}

export async function importPostgres(pool, plan, mode, storage) {
  if (plan.evidence.length && !storage)
    throw new ImportError('El respaldo incluye evidencias. Configura el almacenamiento privado.');
  return transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(16223307)');
    const isReady = await db.query(
      "SELECT to_regclass('migration.sqlite_import') IS NOT NULL AS ready",
    );
    if (!isReady.rows[0].ready)
      throw new ImportError('Prepara el esquema de PostgreSQL con npm run db:migrate:postgres.');
    const {
      rows: [previous],
    } = await db.query(
      'SELECT snapshot_sha256,mapping_version FROM migration.sqlite_import WHERE singleton',
    );
    if (
      previous &&
      (previous.snapshot_sha256 !== plan.summary.snapshotSha256 ||
        previous.mapping_version !== mappingVersion)
    )
      throw new ImportError('El destino pertenece a otro respaldo o versión de mapeo.');
    if (mode === 'verify' && !previous)
      throw new ImportError('El respaldo todavía no fue importado.');
    const checked = [...plan.rows.keys(), ...destinationOnly];
    await db.query(
      'LOCK TABLE ' +
        checked.join(',') +
        ' IN ' +
        (previous ? 'SHARE' : 'SHARE ROW EXCLUSIVE') +
        ' MODE',
    );
    if (!previous) {
      for (const table of checked)
        if (table !== catalog && (await hasRows(db, table)))
          throw new ImportError('El destino contiene datos en ' + table + '. Usa una base nueva.');
      for (const [table, rows] of plan.rows) await insertRows(db, table, rows);
      if (
        (
          await db.query(
            "SELECT to_regprocedure('migration.restore_organization_profiles()') AS present",
          )
        ).rows[0].present
      )
        await db.query('SELECT migration.restore_organization_profiles()');
    }
    for (const [table, rows] of plan.rows) await verifyRows(db, table, rows);
    await verifyBalances(db, plan);
    const order = await db.query('SELECT legacy_id FROM audit.events ORDER BY seq');
    if (order.rows.some((row, i) => row.legacy_id !== plan.rows.get('audit.events')[i].legacy_id))
      throw new ImportError('El orden de la auditoría difiere del historial SQLite.');
    for (const file of plan.evidence) {
      try {
        if (previous) await storage.verifyPrivate(file);
        else await storage.importPrivate(file, file.bytes);
      } catch (error) {
        if (error instanceof ImportError) throw error;
        throw new ImportError('El archivo privado ' + file.id + ' no se pudo guardar o verificar.');
      }
      // Avoid a long idle interval in PostgreSQL while verifying several objects.
      await db.query('SELECT 1');
    }
    if (!previous) {
      if (
        plan.installationId &&
        (await db.query("SELECT to_regclass('identity.installation') AS present")).rows[0].present
      )
        await db.query('UPDATE identity.installation SET id=$1 WHERE singleton', [
          plan.installationId,
        ]);
      await db.query(
        'INSERT INTO migration.sqlite_import (snapshot_sha256,mapping_version) VALUES ($1,$2)',
        [plan.summary.snapshotSha256, mappingVersion],
      );
    }
    return previous ? 'verified' : 'imported';
  });
}
