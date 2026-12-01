import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { buildApp } from '../src/app.ts';
import { connect } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';
import { objectStorage, type Attachment } from '../src/infra/storage.ts';
// @ts-expect-error The fixture drives the existing SQLite application.
import * as fixture from './fixtures/sqlite-review.mjs';
// @ts-expect-error The importer shares the existing SQLite modules.
import { importPostgres } from '../scripts/sqlite-import/postgres.mjs';
// @ts-expect-error The importer shares the existing SQLite modules.
import { planImport } from '../scripts/sqlite-import/plan.mjs';
// @ts-expect-error The importer shares the existing SQLite modules.
import { readSnapshot } from '../scripts/sqlite-import/source.mjs';
// @ts-expect-error Restore is also used by the SQLite application.
import { inspectDatabase, restoreDatabase } from '../src/recovery.mjs';

const { demoPassword, demoUsername, evidenceBytes, makeSqliteReview, secondaryUsername } = fixture;

async function database(t: TestContext) {
  const connection = process.env.ALIVIA_TEST_DATABASE_URL;
  assert(connection, 'Configura ALIVIA_TEST_DATABASE_URL.');
  const url = new URL(connection);
  const name = 'alivia_test_import_' + randomUUID().replaceAll('-', '').slice(0, 18);
  const admin = connect(url.href);
  try {
    await admin.query('CREATE DATABASE ' + name);
  } catch (error) {
    await admin.end();
    throw error;
  }
  url.pathname = '/' + name;
  const pool = connect(url.href);
  t.after(async () => {
    try {
      await pool.end();
      await admin.query('DROP DATABASE ' + name);
    } finally {
      await admin.end();
    }
  });
  await migrate(pool);
  return pool;
}

const origin = 'http://127.0.0.1:4191';
const invitationSecret = 'ensayo-sqlite-con-cuentas-sinteticas';
const checksum = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

test('migra y verifica un respaldo poblado sin duplicar cuentas, saldos o evidencias', async (t) => {
  const pool = await database(t);
  const directory = await mkdtemp(join(tmpdir(), 'alivia-ensayo-sqlite-'));
  t.after(() => rm(directory, { recursive: true }));
  const { snapshot } = await makeSqliteReview(directory);
  const fingerprint = checksum(await readFile(snapshot));
  const plan = planImport(readSnapshot(snapshot));
  assert.equal(plan.summary.counts['identity.users'], 11);
  assert.equal(plan.summary.counts['identity.login_aliases'], 1);
  assert.equal(plan.summary.counts['logistics.handoffs'], 1);
  assert.equal(plan.summary.counts['logistics.returns'], 1);
  assert.equal(plan.summary.counts['logistics.request_revisions'], 1);
  assert.equal(plan.summary.counts['logistics.replacements'], 2);
  assert.equal(plan.summary.archiveCounts.emergencies, 1);
  assert.equal(plan.summary.archiveCounts.reports, 1);
  assert.deepEqual(plan.summary.quantities, {
    requested: 125,
    committed: 18,
    withdrawn: 20,
    received: 16,
    pending: 107,
  });
  assert.equal(plan.summary.inventory.reserved, 2);

  await assert.rejects(
    importPostgres(pool, plan, 'apply', {
      async importPrivate() {
        throw new Error('Almacén de prueba no disponible.');
      },
    }),
    /archivo privado/,
  );
  const rollback = await pool.query('SELECT count(*)::int AS users FROM identity.users');
  assert.equal(rollback.rows[0].users, 0);
  assert.equal((await pool.query('SELECT * FROM migration.sqlite_import')).rowCount, 0);

  const endpoint = process.env.ALIVIA_TEST_S3_ENDPOINT;
  const local =
    endpoint && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(endpoint).hostname);
  const storage = local
    ? objectStorage({
        endpoint,
        bucket: process.env.ALIVIA_TEST_S3_BUCKET!,
        accessKeyId: process.env.ALIVIA_TEST_S3_ACCESS_KEY_ID!,
        secretAccessKey: process.env.ALIVIA_TEST_S3_SECRET_ACCESS_KEY!,
      })
    : undefined;
  const objects = new Map<string, Buffer>();
  const importerStorage = storage ?? {
    async importPrivate(file: Attachment, bytes: Buffer) {
      assert(!objects.has(file.storage_key));
      objects.set(file.storage_key, bytes);
    },
    async verifyPrivate(file: Attachment) {
      assert.equal(checksum(objects.get(file.storage_key)!), file.sha256);
    },
  };
  const app = await buildApp({ pool, origin, invitationSecret, storage });
  try {
    const results = await Promise.all([
      importPostgres(pool, plan, 'apply', importerStorage),
      importPostgres(pool, plan, 'apply', importerStorage),
    ]);
    assert.deepEqual(results.sort(), ['imported', 'verified']);
    assert.equal(await importPostgres(pool, plan, 'verify', importerStorage), 'verified');
    const {
      rows: [community],
    } = await pool.query(
      "SELECT population,locality FROM org.organizations WHERE kind='COM' AND name=$1",
      ['Sector El Arenal'],
    );
    assert.equal(community?.population, 140);
    assert.equal(community?.locality, 'Castilla');
    await assert.rejects(
      importPostgres(
        pool,
        {
          ...plan,
          summary: { ...plan.summary, snapshotSha256: 'f'.repeat(64) },
        },
        'apply',
        importerStorage,
      ),
      /otro respaldo/,
    );

    const loggedIn = await app.inject({
      method: 'POST',
      url: '/api/v2/auth/login',
      payload: { username: secondaryUsername, password: demoPassword },
    });
    assert.equal(loggedIn.statusCode, 200, loggedIn.body);
    assert.equal(loggedIn.json().user.username, demoUsername.COM);
    assert.equal(loggedIn.json().user.role, 'COM');
    const suspended = await app.inject({
      method: 'POST',
      url: '/api/v2/auth/login',
      payload: { username: 'nina.soto', password: demoPassword },
    });
    assert.equal(suspended.statusCode, 401);
    const cookie = { alivia_session: loggedIn.cookies[0].value };
    const reservedAlias = await app.inject({
      method: 'POST',
      url: '/api/v2/auth/register',
      headers: { 'X-Request-ID': randomUUID() },
      payload: {
        name: 'Cuenta de ensayo',
        username: secondaryUsername,
        role: 'ONG',
        password: 'ensayo-local-alivia',
      },
    });
    assert.equal(reservedAlias.statusCode, 409, reservedAlias.body);
    const [dispatch] = plan.rows.get('logistics.dispatches');
    const tracking = await app.inject(
      '/api/v2/public/track/' + dispatch.legacy_public_code.toLowerCase(),
    );
    assert.equal(tracking.statusCode, 200, tracking.body);
    const response = tracking.json();
    assert.match(response.code, /^ALV-[A-Z2-9]{6}$/);
    assert.equal(response.stage, 'delivered');
    assert(response.events.some((event: { category: string }) => event.category === 'entregas'));
    assert(!tracking.body.includes('destination_reference'));
    const trackedCase = await app.inject('/api/v2/public/track/' + response.code);
    assert.deepEqual(trackedCase.json(), response);
    const closed = await app.inject('/api/v2/public/cases?stage=closed');
    assert.equal(closed.statusCode, 200, closed.body);
    assert.equal(closed.json().total, 1);

    const [receipt] = plan.rows.get('logistics.receipts');
    const receiptDetails = await app.inject({
      url: '/api/v2/receipts/' + receipt.id,
      cookies: cookie,
    });
    assert.equal(receiptDetails.statusCode, 200, receiptDetails.body);
    const [file] = receiptDetails.json().files;
    assert.equal(file.size_bytes, evidenceBytes.length);
    const downloadPath = '/api/v2/evidence/' + file.id + '/download-url';
    assert.equal((await app.inject(downloadPath)).statusCode, 401);
    if (storage) {
      const download = await app.inject({ url: downloadPath, cookies: cookie });
      assert.equal(download.statusCode, 200, download.body);
      const object = await fetch(download.json().url);
      assert.equal(object.status, 200);
      assert.deepEqual(Buffer.from(await object.arrayBuffer()), evidenceBytes);
      const unsigned = await fetch(download.json().url.split('?')[0]);
      assert([401, 403].includes(unsigned.status));
    }
  } finally {
    await app.close();
    storage?.close();
  }
  const [lot] = plan.rows.get('logistics.lots');
  await pool.query('UPDATE logistics.lots SET physical=physical+1 WHERE id=$1', [lot.id]);
  await assert.rejects(
    importPostgres(pool, plan, 'verify', importerStorage),
    /logistics.lots difieren/,
  );
  const restoreStarted = performance.now();
  const recovered = await restoreDatabase(snapshot, join(directory, 'recovered'));
  assert.deepEqual(inspectDatabase(recovered), inspectDatabase(snapshot));
  assert(performance.now() - restoreStarted < 900_000);
  assert.equal(checksum(await readFile(snapshot)), fingerprint);
});

test('admite un respaldo limpio y rechaza un manifiesto alterado o una base ocupada', async (t) => {
  const pool = await database(t);
  const directory = await mkdtemp(join(tmpdir(), 'alivia-ensayo-limpio-'));
  t.after(() => rm(directory, { recursive: true }));
  const { snapshot } = await makeSqliteReview(directory, false);
  const plan = planImport(readSnapshot(snapshot));
  assert.equal(plan.summary.counts['identity.users'], 1);
  assert.equal(plan.summary.counts['logistics.requests'], 0);
  await assert.rejects(importPostgres(pool, plan, 'verify'), /todavía no fue importado/);
  assert.equal(await importPostgres(pool, plan, 'apply'), 'imported');
  assert.equal(await importPostgres(pool, plan, 'verify'), 'verified');
  const occupied = await database(t);
  await occupied.query(
    "INSERT INTO identity.users(name,username,admin) VALUES ('Cuenta local','ocupada',true)",
  );
  await assert.rejects(importPostgres(occupied, plan, 'apply'), /destino contiene datos/);
  assert.equal(
    (await occupied.query('SELECT username FROM identity.users')).rows[0].username,
    'ocupada',
  );
  const manifest = JSON.parse(await readFile(snapshot + '.manifest.json', 'utf8'));
  await writeFile(
    snapshot + '.manifest.json',
    JSON.stringify({ ...manifest, sha256: '0'.repeat(64) }),
  );
  assert.throws(() => readSnapshot(snapshot), /huella del respaldo/);
});
