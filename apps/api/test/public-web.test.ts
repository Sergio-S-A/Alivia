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

const adminUrl = process.env.ALIVIA_TEST_DATABASE_URL;
const secret = 'test-public-web-sql-contract-secret-32-chars';

test(
  'public-web SQL direct queries, 0010 indexes, 0011 legacy cleanup, and retired routes',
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
    });

    try {
      await migrate(pool);

      // Verify 0010 indexes exist and 0011 removed migration schema + legacy columns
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

      const { rows: legacySchemas } = await pool.query(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name = 'migration'`,
      );
      assert.equal(legacySchemas.length, 0);

      const { rows: legacyCols } = await pool.query(
        `SELECT column_name FROM information_schema.columns
         WHERE (table_schema='logistics' AND table_name='dispatches' AND column_name='legacy_public_code')
            OR (table_schema='logistics' AND table_name='requests' AND column_name='legacy_case_state')
            OR (table_schema='audit' AND table_name='events' AND column_name='legacy_id')`,
      );
      assert.equal(legacyCols.length, 0);

      const pass = 'AliviaParity2026!';
      const area = {
        countryCode: 'PE' as const,
        departmentCode: '20' as const,
        provinceCode: '2001',
        districtCode: '200104',
        catalogVersion: territoryRows('departments').version,
      };
      const loc = { latitude: -5.201467, longitude: -80.622789, reference: 'Castilla centro' };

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
          name: 'Comunidad Castilla Norte Privada',
          contact: '999111222',
          locality: 'Castilla',
          population: 250,
          area,
          location: loc,
        });
        await decideAdmission(db, admin, comAdm.id, { approved: true });

        const ngoAdm = await applyForOrganization(db, ngoSignup.actor, {
          kind: 'ONG',
          name: 'ONG Solidaria Privada',
          contact: '999333444',
          area,
        });
        await decideAdmission(db, admin, ngoAdm.id, { approved: true });

        const briAdm = await applyForOrganization(db, briSignup.actor, {
          kind: 'BRI',
          name: 'Brigada Norte Privada',
          contact: '999555666',
          area,
        });
        await decideAdmission(db, admin, briAdm.id, { approved: true });

        const { actor: com } = await logIn(db, { username: 'com_pub', password: pass });
        const { actor: ngo } = await logIn(db, { username: 'ngo_pub', password: pass });
        const { actor: bri } = await logIn(db, { username: 'bri_pub', password: pass });

        const center = await savePlace(db, com, {
          name: 'Local comunal secreto',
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

      const dispatch1Code = publicTrackingCode('dispatch', disp1.id);

      // Summary totals & redaction
      const summary = await queryPublicSummarySql(pool);
      assert.deepEqual(summary.totals, {
        emergenciesActive: 0,
        requestsTotal: 2,
        requestsOpen: 1,
        requestsAttended: 1,
        dispatchesActive: 0,
        dispatchesInTransit: 0,
        deliveriesConfirmed: 1,
        unitsRequested: 30,
        unitsCommitted: 20,
        unitsDelivered: 18,
        communitiesReached: 1,
        organizationsActive: 1,
        brigadesActive: 1,
        transactionsTotal: 10,
      });
      assert.equal(summary.recentCases.length, 2);
      const summaryText = JSON.stringify(summary);
      assert.ok(!summaryText.includes('Privada'));
      assert.ok(!summaryText.includes('secreto'));

      // Cases filters & search (including synthetic dispatch code ENV-...)
      // req1 received 18/20 conforming (2 damaged), so it stays in 'transit' (not 100% completed).
      const deliveredCases = await queryPublicCasesSql(pool, {
        page: 1,
        pageSize: 12,
        stage: 'delivered',
      });
      assert.equal(deliveredCases.items.length, 0);

      const transitCases = await queryPublicCasesSql(pool, {
        page: 1,
        pageSize: 12,
        stage: 'transit',
      });
      assert.equal(transitCases.items.length, 1);
      assert.equal(transitCases.items[0].code, req1.code);
      assert.equal(transitCases.items[0].communityName, 'Comunidad Castilla Norte Privada');
      assert.equal(transitCases.items[0].provinceName, 'PIURA');
      assert.equal(transitCases.items[0].departmentName, 'PIURA');
      assert.equal(transitCases.items[0].state, 'CON_OBSERVACIONES');
      assert.equal(transitCases.items[0].unitsRequested, 20);
      assert.equal(transitCases.items[0].unitsConfirmed, 18);
      assert.equal(transitCases.items[0].unitsDifferences, 2);
      assert.equal(transitCases.items[0].unitsWaiting, 0);
      assert.equal(transitCases.items[0].unitsInAttention, 0);
      assert.ok(!JSON.stringify(transitCases).includes('ONG Solidaria'));
      assert.ok(!JSON.stringify(transitCases).includes('Brigada Norte'));
      assert.ok(!JSON.stringify(transitCases).includes('secreto'));
      assert.deepEqual(transitCases.facets.countsByStage, {
        all: 2,
        open: 1,
        transit: 1,
        delivered: 0,
      });

      const byDispatchSearch = await queryPublicCasesSql(pool, {
        page: 1,
        pageSize: 12,
        q: dispatch1Code,
      });
      assert.equal(byDispatchSearch.items.length, 1);
      assert.equal(byDispatchSearch.items[0].code, req1.code);

      // Sort & Peru date-range filters
      const oldestFirst = await queryPublicCasesSql(pool, { sort: 'oldest' });
      const newestFirst = await queryPublicCasesSql(pool, { sort: 'recent' });
      assert.equal(oldestFirst.items.length, 2);
      assert.equal(newestFirst.items.length, 2);
      assert.equal(oldestFirst.items[0].code, req1.code);
      assert.equal(newestFirst.items[0].code, req2.code);
      const futureRange = await queryPublicCasesSql(pool, {
        from: '2099-01-01',
        to: '2099-12-31',
      });
      assert.equal(futureRange.items.length, 0);

      // Transactions pagination, category filter, search & CSV
      const allTx = await queryPublicTransactionsSql(pool, { page: 1, pageSize: 20 });
      assert.equal(allTx.filteredTotal, 10);
      assert.equal(allTx.facets.countsByCategory.entregas, 1);
      assert.equal(allTx.facets.countsByCategory.incidencias, 1);
      assert.equal(allTx.facets.countsByCategory.solicitudes, 2);

      const onlyDeliveries = await queryPublicTransactionsSql(pool, {
        page: 1,
        pageSize: 5,
        category: 'entregas',
      });
      assert.equal(onlyDeliveries.items.length, 1);
      assert.equal(onlyDeliveries.items[0].units, 18);
      assert.equal(onlyDeliveries.items[0].hasDifference, true);
      assert.equal(onlyDeliveries.items[0].communityName, 'Comunidad Castilla Norte Privada');
      assert.equal(onlyDeliveries.items[0].provinceName, 'PIURA');
      assert.equal(onlyDeliveries.items[0].departmentName, 'PIURA');
      assert.match(onlyDeliveries.items[0].summary, /18 Agua potable recibidos/);
      assert.match(onlyDeliveries.items[0].summary, /2 con observaciones/);

      const txOldest = await queryPublicTransactionsSql(pool, {
        page: 1,
        pageSize: 20,
        sort: 'oldest',
      });
      assert.equal(txOldest.items.length, 10);
      assert.equal(txOldest.items[0].id, allTx.items[allTx.items.length - 1].id);
      const txFuture = await queryPublicTransactionsSql(pool, {
        from: '2099-01-01',
        to: '2099-12-31',
      });
      assert.equal(txFuture.items.length, 0);
      assert.equal(txFuture.filteredTotal, 0);

      const csv = publicTransactionsToCsv(
        (await queryPublicTransactionsSql(pool, { csv: true })).csvRows,
      );
      assert.match(csv, /^\uFEFFFecha y hora,Categoría,Movimiento,Comunidad,/);
      assert.ok(csv.includes(req1.code));
      assert.ok(csv.includes('Comunidad Castilla Norte Privada'));
      assert.ok(
        !/ONG Solidaria|Brigada Norte|Local comunal|secreto|Envase roto|Desvío menor|999111222/.test(
          csv,
        ),
      );

      // Tracking by both ALV-* and ENV-*
      const trackByReq = await queryPublicTrackingSql(pool, req1.code);
      assert.ok(trackByReq);
      assert.equal(trackByReq.matchedBy, 'request');
      assert.equal(trackByReq.code, req1.code);
      assert.equal(trackByReq.communityName, 'Comunidad Castilla Norte Privada');
      assert.equal(trackByReq.provinceName, 'PIURA');
      assert.equal(trackByReq.departmentName, 'PIURA');
      assert.equal(trackByReq.unitsDelivered, 18);
      assert.equal(trackByReq.items[0].differences, 2);
      assert.equal(trackByReq.dispatches[0].code, dispatch1Code);
      const trackJson = JSON.stringify(trackByReq);
      assert.ok(
        !/ONG Solidaria|Brigada Norte|Local comunal|Envase roto|Desvío menor|"damaged"|"wrong"|"missing"|"reason"/.test(
          trackJson,
        ),
      );

      const trackByDisp = await queryPublicTrackingSql(pool, dispatch1Code);
      assert.ok(trackByDisp);
      assert.equal(trackByDisp.matchedBy, 'dispatch');
      assert.equal(trackByDisp.focusedDispatchCode, dispatch1Code);
      assert.equal(trackByDisp.code, req1.code);

      const trackOpen = await queryPublicTrackingSql(pool, req2.code);
      assert.ok(trackOpen);
      assert.equal(trackOpen.stage, 1);

      // HTTP routes: retired /api/state, /api/workspace-events, /api/v2/* return 404
      assert.equal((await app.inject({ method: 'GET', url: '/api/state' })).statusCode, 404);
      assert.equal(
        (await app.inject({ method: 'GET', url: '/api/workspace-events' })).statusCode,
        404,
      );
      assert.equal((await app.inject({ method: 'GET', url: '/api/v2/health' })).statusCode, 404);

      const trackRes = await app.inject({
        method: 'GET',
        url: `/api/public/track/${req1.code}`,
      });
      assert.equal(trackRes.statusCode, 200);
      assert.match(String(trackRes.headers['cache-control']), /public, max-age=15/);
      assert.equal(trackRes.json().code, req1.code);

      const scope = '/api/public/track/' + req1.code + '/movements';
      const expected = allTx.items.filter((row) => row.trackCode === req1.code);
      const getScope = (url: string) => app.inject({ method: 'GET', url });
      const firstPage = (await getScope(scope + '?pageSize=2')).json();
      assert.equal(firstPage.pagination.total, expected.length);
      assert.deepEqual(firstPage.items, expected.slice(0, 2));
      assert.deepEqual(
        (await getScope(scope + '?pageSize=2&page=2')).json().items,
        expected.slice(2, 4),
      );
      const byDispatch = (await getScope(scope + '?dispatch=' + dispatch1Code)).json();
      assert.deepEqual(
        byDispatch.items,
        expected.filter((row) => row.code === dispatch1Code),
      );
      assert.ok(
        !/ONG Solidaria|Brigada Norte|secreto|999111222|Envase roto|Desvío menor|Local comunal/.test(
          JSON.stringify(byDispatch),
        ),
      );
      assert.equal(
        (await getScope('/api/public/track/' + req2.code + '/movements?dispatch=' + dispatch1Code))
          .statusCode,
        404,
      );
      for (const invalid of [
        scope + '?dispatch=',
        scope + '?dispatch=ENV-0',
        scope + '?q=Castilla',
        '/api/public/track/nada/movements',
      ]) {
        assert.equal((await getScope(invalid)).statusCode, 422);
      }

      const csvRes = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=csv',
      });
      assert.equal(csvRes.statusCode, 200);
      assert.match(String(csvRes.headers['content-type']), /text\/csv/);
      assert.equal(csvRes.body, csv);

      const csvFutureRes = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=csv&from=2099-01-01&to=2099-12-31',
      });
      assert.equal(csvFutureRes.statusCode, 200);
      assert.equal(csvFutureRes.body.trim().split('\n').length, 1);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);
