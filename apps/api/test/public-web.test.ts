import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';
import { buildApp } from '../src/app.ts';
import { connect, transaction } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';
import { bootstrapAdministrator, logIn, signUp } from '../src/modules/identity/repository.ts';
import {
  applyForOrganization,
  decideAdmission,
  savePlace,
} from '../src/modules/organizations/repository.ts';
import { territoryRows } from '../src/modules/territory/repository.ts';
import { submitRequest } from '../src/modules/requests/repository.ts';
import { addLot, commit, prepareAssignment } from '../src/modules/inventory/repository.ts';
import {
  claimDispatch,
  registerArrival,
  reportIncident,
  resumeDispatch,
  verifyDispatchRoute,
  withdrawDispatch,
} from '../src/modules/dispatch/repository.ts';
import { receiveDispatch } from '../src/modules/receipts/repository.ts';
import {
  publicTransactionsToCsv,
  queryPublicCasesSql,
  queryPublicSummarySql,
  queryPublicTrackingSql,
  queryPublicTransactionsSql,
} from '../src/modules/transparency/public-web.ts';
// @ts-expect-error Parity comparison against legacy JS projection on the same PostgreSQL snapshot.
import { directoryScope } from '../src/browser/directory.mjs';
// @ts-expect-error Parity comparison against legacy JS projection on the same PostgreSQL snapshot.
import { logisticsScope } from '../src/browser/logistics.mjs';
// @ts-expect-error Parity comparison against legacy JS projection on the same PostgreSQL snapshot.
import * as legacyLedger from '../src/public-ledger.mjs';

const adminUrl = process.env.ALIVIA_TEST_DATABASE_URL;
const secret = 'test-public-web-sql-parity-secret-32-chars';

test(
  'public-web SQL direct queries match legacy public-ledger contract and retire /api/state',
  { skip: !adminUrl },
  async () => {
    const tempDb = `alivia_pub_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const system = new pg.Client({ connectionString: adminUrl });
    await system.connect();
    await system.query(`CREATE DATABASE ${tempDb}`);
    const testUrl = new URL(adminUrl!);
    testUrl.pathname = `/${tempDb}`;
    const pool = connect(testUrl.href);
    const app = await buildApp({
      pool,
      origin: 'http://127.0.0.1:4191',
      invitationSecret: secret,
      docsEnabled: false,
    });

    try {
      await migrate(pool);

      // Verify 0010 indexes exist in pg_indexes
      const { rows: idxRows } = await pool.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE indexname = ANY($1::text[])`,
        [
          [
            'handoffs_pending_to_brigade_idx',
            'assignments_state_request_idx',
            'dispatches_state_created_idx',
            'receipts_final_dispatch_idx',
            'audit_events_entity_seq_idx',
          ],
        ],
      );
      assert.equal(idxRows.length, 5);

      const pass = 'AliviaParity2026!';
      const area = {
        countryCode: 'PE' as const,
        departmentCode: '20' as const,
        provinceCode: '2001',
        districtCode: '200104',
        catalogVersion: territoryRows('departments').version,
      };
      const loc = { latitude: -5.201467, longitude: -80.622789, reference: 'Castilla centro' };

      // Seed actors & organizations, then execute each lifecycle step in its own transaction
      // (matching real HTTP requests with distinct occurred_at timestamps).
      const actors = await transaction(pool, async (db) => {
        await bootstrapAdministrator(db, { username: 'root_pub', name: 'Root', password: pass });
        const { actor: admin } = await logIn(db, { username: 'root_pub', password: pass });

        const comSignup = await signUp(db, {
          name: 'Comunidad Test',
          username: 'com_pub',
          role: 'COM',
          password: pass,
        });
        const ngoSignup = await signUp(db, {
          name: 'ONG Test',
          username: 'ngo_pub',
          role: 'ONG',
          password: pass,
        });
        const briSignup = await signUp(db, {
          name: 'Brigada Test',
          username: 'bri_pub',
          role: 'BRI',
          password: pass,
        });

        const comAdm = await applyForOrganization(db, comSignup.actor, {
          kind: 'COM',
          name: 'Comunidad Castilla Norte',
          contact: '999111222',
          locality: 'Castilla',
          population: 250,
          area,
          location: loc,
        });
        await decideAdmission(db, admin, comAdm.id, { approved: true });

        const ngoAdm = await applyForOrganization(db, ngoSignup.actor, {
          kind: 'ONG',
          name: 'ONG Solidaria Piura',
          contact: '999333444',
          area,
        });
        await decideAdmission(db, admin, ngoAdm.id, { approved: true });

        const briAdm = await applyForOrganization(db, briSignup.actor, {
          kind: 'BRI',
          name: 'Brigada Norte',
          contact: '999555666',
          area,
        });
        await decideAdmission(db, admin, briAdm.id, { approved: true });

        const { actor: com } = await logIn(db, { username: 'com_pub', password: pass });
        const { actor: ngo } = await logIn(db, { username: 'ngo_pub', password: pass });
        const { actor: bri } = await logIn(db, { username: 'bri_pub', password: pass });

        const center = await savePlace(db, com, {
          name: 'Local comunal',
          location: loc,
          function: 'Recepción',
        });
        const wh = await savePlace(db, ngo, {
          name: 'Almacén Central',
          location: loc,
        });
        await addLot(db, ngo, {
          warehouseId: wh.id,
          productId: 'agua',
          batch: 'L-01',
          expiry: '2028-12-31',
          quantity: 100,
        });
        return { com, ngo, bri, center, wh };
      });

      const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
      const { com, ngo, bri, center, wh } = actors;

      const req1 = await transaction(pool, (db) =>
        submitRequest(db, com, {
          centerId: center.id,
          destinationVersion: center.version,
          destinationConfirmed: true,
          situation: 'Lluvias intensas',
          justification: 'Familias sin agua potable',
          population: 120,
          lines: [{ productId: 'agua', quantity: 20 }],
        }),
      );
      await tick();
      const assign1 = await transaction(pool, (db) =>
        commit(db, ngo, req1.id, {
          warehouseId: wh.id,
          version: req1.version,
          lines: [{ productId: 'agua', quantity: 20 }],
        }),
      );
      await tick();
      const prepared = await transaction(pool, (db) =>
        prepareAssignment(db, ngo, assign1.id, {
          version: assign1.version,
          confirmed: true,
        }),
      );
      await tick();
      const disp1 = await transaction(pool, (db) =>
        claimDispatch(db, bri, assign1.id, {
          version: prepared.version,
          capacityConfirmed: true,
        }),
      );
      await tick();
      const verified = await transaction(pool, (db) =>
        verifyDispatchRoute(db, bri, disp1.id, {
          version: disp1.version,
          available: true,
          source: 'Campo',
          location: 'Vía Castilla',
        }),
      );
      await tick();
      const withdrawn = await transaction(pool, (db) =>
        withdrawDispatch(db, bri, disp1.id, {
          version: verified.version,
          complete: true,
        }),
      );
      await tick();
      const incident = await transaction(pool, (db) =>
        reportIncident(db, bri, disp1.id, {
          version: withdrawn.version,
          kind: 'RUTA_BLOQUEADA',
          location: 'Puente',
          reason: 'Desvío menor',
        }),
      );
      await tick();
      const reverified = await transaction(pool, (db) =>
        verifyDispatchRoute(db, bri, disp1.id, {
          version: incident.version,
          available: true,
          source: 'Campo',
          location: 'Puente alterno',
        }),
      );
      await tick();
      const resumed = await transaction(pool, (db) =>
        resumeDispatch(db, bri, disp1.id, {
          version: reverified.version,
          location: 'Puente alterno',
          reason: 'Ruta despejada',
        }),
      );
      await tick();
      await transaction(pool, (db) =>
        registerArrival(db, bri, disp1.id, {
          version: resumed.version,
          location: 'Local comunal',
        }),
      );
      await tick();
      await transaction(pool, (db) =>
        receiveDispatch(db, com, disp1.id, {
          version: 0,
          final: true,
          observation: '2 dañados en traslado',
          evidenceIds: [],
          lines: [
            {
              productId: 'agua',
              conforming: 18,
              damaged: 2,
              wrong: 0,
              missing: 0,
              reason: 'Envase roto',
            },
          ],
        }),
      );
      await tick();
      const req2 = await transaction(pool, (db) =>
        submitRequest(db, com, {
          centerId: center.id,
          destinationVersion: center.version,
          destinationConfirmed: true,
          situation: 'Necesidad adicional',
          justification: 'Apoyo complementario',
          duplicateReason: 'Segundo sector afectado',
          population: 80,
          lines: [{ productId: 'agua', quantity: 10 }],
        }),
      );

      const seeded = {
        req1Code: req1.code,
        req2Code: req2.code,
        dispatch1Code: publicTrackingCode('dispatch', disp1.id),
      };

      // Compare SQL direct output vs legacy public-ledger output on the exact same DB snapshot
      const legacySnapshot = {
        ...(await directoryScope(pool, undefined, secret)),
        ...(await logisticsScope(pool, undefined)),
      };

      const legacySummary = legacyLedger.buildPublicSummary(legacySnapshot);
      const sqlSummary = await queryPublicSummarySql(pool);
      assert.deepEqual(sqlSummary, legacySummary);

      for (const params of [
        { page: 1, pageSize: 12 },
        { page: 1, pageSize: 1, stage: 'delivered' },
        { page: 1, pageSize: 12, stage: 'open' },
        { page: 1, pageSize: 12, q: 'castilla' },
        { page: 1, pageSize: 12, q: seeded.dispatch1Code },
      ]) {
        const legacyCases = legacyLedger.queryPublicCases(legacySnapshot, params);
        const sqlCases = await queryPublicCasesSql(pool, params);
        assert.deepEqual(sqlCases, legacyCases);
      }

      for (const params of [
        { page: 1, pageSize: 20 },
        { page: 1, pageSize: 5, category: 'traslados' },
        { page: 1, pageSize: 5, category: 'entregas' },
        { page: 1, pageSize: 5, category: 'incidencias' },
        { page: 1, pageSize: 10, q: seeded.req1Code },
      ]) {
        const { csvRows: _lCsv, ...legacyTx } = legacyLedger.queryPublicTransactions(
          legacySnapshot,
          params,
        );
        const { csvRows: _sCsv, ...sqlTx } = await queryPublicTransactionsSql(pool, params);
        assert.deepEqual(sqlTx, legacyTx);
      }

      const legacyCsv = legacyLedger.transactionsToCsv(
        legacyLedger.queryPublicTransactions(legacySnapshot, {}).csvRows,
      );
      const sqlCsv = publicTransactionsToCsv(
        (await queryPublicTransactionsSql(pool, { csv: true })).csvRows,
      );
      assert.equal(sqlCsv, legacyCsv);

      for (const code of [seeded.req1Code, seeded.req2Code, seeded.dispatch1Code]) {
        const legacyTrack = legacyLedger.buildPublicTracking(legacySnapshot, code);
        const sqlTrack = await queryPublicTrackingSql(pool, code);
        assert.deepEqual(sqlTrack, legacyTrack);
      }

      // HTTP checks: retired /api/state returns 404, public routes work & return cache headers
      const stateRes = await app.inject({ method: 'GET', url: '/api/state' });
      assert.equal(stateRes.statusCode, 404);

      const trackRes = await app.inject({
        method: 'GET',
        url: `/api/public/track/${seeded.req1Code}`,
      });
      assert.equal(trackRes.statusCode, 200);
      assert.match(String(trackRes.headers['cache-control']), /public, max-age=15/);
      assert.equal(trackRes.json().code, seeded.req1Code);

      const csvRes = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=csv',
      });
      assert.equal(csvRes.statusCode, 200);
      assert.match(String(csvRes.headers['content-type']), /text\/csv/);
      assert.equal(csvRes.body, legacyCsv);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);
