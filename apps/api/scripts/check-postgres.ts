import assert from 'node:assert/strict';
import { Client } from 'pg';

const connectionString = process.env.ALIVIA_TEST_DATABASE_URL;
assert(connectionString, 'Configura ALIVIA_TEST_DATABASE_URL para la base de verificación.');

const client = new Client({
  connectionString,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 5_000,
});
await client.connect();

try {
  const { rows } = await client.query<{ server_version_num: string }>('SHOW server_version_num');
  const version = Number(rows[0]?.server_version_num);
  assert(version >= 160000 && version < 170000, 'La base de verificación debe usar PostgreSQL 16.');

  await client.query('BEGIN');
  try {
    await client.query('CREATE TEMPORARY TABLE alivia_ci_check (value integer NOT NULL)');
    await client.query('INSERT INTO alivia_ci_check (value) VALUES ($1)', [16]);
    const check = await client.query<{ value: number }>('SELECT value FROM alivia_ci_check');
    assert.equal(check.rows[0]?.value, 16);
  } finally {
    await client.query('ROLLBACK');
  }
  console.log(
    `Conexión y transacción verificadas en PostgreSQL ${Math.floor(version / 10_000)}.${version % 10_000}`,
  );
} finally {
  await client.end();
}
