import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { formatSequentialPublicCode } from '@alivia/contracts/public-code.mjs';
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
import { correctRequest, submitRequest } from '../src/modules/requests/repository.ts';
import { addLot, commit, prepareAssignment } from '../src/modules/inventory/repository.ts';
import {
  acceptReturn,
  askReturn,
  claimDispatch,
  registerArrival,
  reportIncident,
  resumeDispatch,
  verifyDispatchRoute,
  withdrawDispatch,
} from '../src/modules/dispatch/repository.ts';
import { authorizeReplacement, receiveDispatch } from '../src/modules/receipts/repository.ts';
import { receiptDocument } from '../src/modules/transparency/read.ts';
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

      const emptySummary = await queryPublicSummarySql(pool);
      assert.equal(emptySummary.totals.requestsTotal, 0);
      assert.equal(emptySummary.totals.unitsRequested, 0);
      assert.deepEqual(emptySummary.recentCases, []);
      const emptyLedger = await queryPublicTransactionsSql(pool, { page: 5, pageSize: 3 });
      assert.deepEqual(emptyLedger.items, []);
      assert.deepEqual(emptyLedger.pagination, {
        page: 1,
        pageSize: 3,
        total: 0,
        totalPages: 1,
        from: 0,
        to: 0,
      });
      assert.equal(emptyLedger.facets.countsByCategory.all, 0);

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
      const unserved = await queryPublicSummarySql(pool);
      assert.equal(unserved.totals.communitiesReached, 0);
      assert.equal(unserved.totals.unitsDelivered, 0);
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
      const receipt1 = await transaction(pool, (db) =>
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

      const dispatch1Code = disp1.code;
      assert.equal(req1.code, 'ALV-00000001');
      assert.equal(req2.code, 'ALV-00000002');
      assert.equal(dispatch1Code, 'ENV-00000001');
      assert.equal(formatSequentialPublicCode('request', 32), 'ALV-00000010');
      assert.equal(formatSequentialPublicCode('dispatch', 32n ** 8n), 'ENV-100000000');

      // Summary totals & redaction
      const summary = await queryPublicSummarySql(pool);
      assert.deepEqual(summary.totals, {
        emergenciesActive: 0,
        requestsTotal: 2,
        requestsOpen: 2,
        requestsInProgress: 0,
        requestsAttended: 0,
        unitsUnderVerification: 0,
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
      // req1 received 18/20 conforming (2 damaged), so it is pending with no active load.
      const deliveredCases = await queryPublicCasesSql(pool, {
        page: 1,
        pageSize: 12,
        stage: 'delivered',
      });
      assert.equal(deliveredCases.items.length, 0);
      assert.deepEqual(deliveredCases.facets.countsByStage, {
        all: 2,
        open: 2,
        transit: 0,
        delivered: 0,
      });
      assert.deepEqual(deliveredCases.pagination, {
        page: 1,
        pageSize: 12,
        total: 0,
        totalPages: 1,
        from: 0,
        to: 0,
      });

      const transitCases = await queryPublicCasesSql(pool, {
        page: 1,
        pageSize: 12,
        stage: 'transit',
      });
      assert.equal(transitCases.items.length, 0);
      const pendingCases = await queryPublicCasesSql(pool, { stage: 'open', q: req1.code });
      assert.equal(pendingCases.items[0].progressPercent, 90);
      assert.equal(pendingCases.items.length, 1);
      assert.equal(pendingCases.items[0].code, req1.code);
      assert.equal(pendingCases.items[0].communityName, 'Comunidad Castilla Norte Privada');
      assert.equal(pendingCases.items[0].provinceName, 'PIURA');
      assert.equal(pendingCases.items[0].departmentName, 'PIURA');
      assert.equal(pendingCases.items[0].state, 'CON_OBSERVACIONES');
      assert.equal(pendingCases.items[0].unitsRequested, 20);
      assert.equal(pendingCases.items[0].unitsConfirmed, 18);
      assert.equal(pendingCases.items[0].unitsDifferences, 2);
      assert.equal(pendingCases.items[0].unitsWaiting, 0);
      assert.equal(pendingCases.items[0].unitsInAttention, 0);
      assert.ok(!JSON.stringify(pendingCases).includes('ONG Solidaria'));
      assert.ok(!JSON.stringify(pendingCases).includes('Brigada Norte'));
      assert.ok(!JSON.stringify(pendingCases).includes('secreto'));
      assert.deepEqual(pendingCases.facets.countsByStage, {
        all: 2,
        open: 2,
        transit: 0,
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
      const lastPage = await queryPublicCasesSql(pool, { page: 99, pageSize: 1, sort: 'oldest' });
      assert.equal(lastPage.items[0].code, req2.code);
      assert.deepEqual(lastPage.pagination, {
        page: 2,
        pageSize: 1,
        total: 2,
        totalPages: 2,
        from: 2,
        to: 2,
      });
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

      const lastLedgerPage = await queryPublicTransactionsSql(pool, { page: 1000000, pageSize: 4 });
      assert.deepEqual(lastLedgerPage.items, allTx.items.slice(8));
      assert.deepEqual(lastLedgerPage.pagination, {
        page: 3,
        pageSize: 4,
        total: 10,
        totalPages: 3,
        from: 9,
        to: 10,
      });
      const noMatch = await queryPublicTransactionsSql(pool, {
        category: 'entregas',
        q: 'Sin coincidencias',
      });
      assert.deepEqual(noMatch.items, []);
      assert.equal(noMatch.pagination.total, 0);
      assert.deepEqual(noMatch.facets, allTx.facets);
      const matching = await queryPublicTransactionsSql(pool, { category: 'entregas', q: 'Agua' });
      assert.equal(matching.pagination.total, 1);
      assert.deepEqual(matching.facets, allTx.facets);
      assert.deepEqual(
        matching.items,
        allTx.items.filter((row) => row.category === 'entregas'),
      );

      const onlyDeliveries = await queryPublicTransactionsSql(pool, {
        page: 1,
        pageSize: 5,
        category: 'entregas',
      });
      assert.equal(onlyDeliveries.items.length, 1);
      assert.equal(onlyDeliveries.items[0].units, 18);
      assert.equal(onlyDeliveries.items[0].quantity, 18);
      assert.equal(onlyDeliveries.items[0].observations, 2);
      assert.equal(onlyDeliveries.items[0].productName, 'Agua potable');
      assert.equal(onlyDeliveries.items[0].productUnit, 'bidón de 20 L');
      assert.equal(onlyDeliveries.items[0].hasDifference, true);
      assert.equal(onlyDeliveries.items[0].communityName, 'Comunidad Castilla Norte Privada');
      assert.equal(onlyDeliveries.items[0].provinceName, 'PIURA');
      assert.equal(onlyDeliveries.items[0].departmentName, 'PIURA');
      assert.match(onlyDeliveries.items[0].summary, /18 Agua potable recibidos/);
      assert.match(onlyDeliveries.items[0].summary, /2 con observaciones/);

      const onlyReservas = await queryPublicTransactionsSql(pool, {
        category: 'reservas',
      });
      assert.equal(onlyReservas.items.length, 2);
      assert.equal(onlyReservas.items[0].categoryLabel, 'Reserva');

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
      assert.match(
        csv,
        /^\uFEFFFecha y hora \(Perú\),Categoría,Movimiento,Comunidad,Distrito,Provincia,Departamento,Producto,Unidad,Cantidad,Esperado,Con observaciones,Tipo de código,Código,Solicitud,Resumen/,
      );
      assert.match(csv, /\r\n\d{4}-\d{2}-\d{2} \d{2}:\d{2},/);
      assert.ok(!/T\d{2}:\d{2}:\d{2}\.\d{3}Z/.test(csv));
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
      const beyondScope = (await getScope(scope + '?pageSize=2&page=1000000')).json();
      assert.deepEqual(
        beyondScope.items,
        expected.slice(Math.floor((expected.length - 1) / 2) * 2),
      );
      assert.equal(beyondScope.pagination.page, Math.ceil(expected.length / 2));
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

      // Atomic per-product rows, replacement, request revision snapshot, partial return, and RETIRO_IMPOSIBLE category
      await transaction(pool, async (db) => {
        await addLot(db, ngo, {
          warehouseId: wh.id,
          productId: 'frazada',
          batch: 'L-02',
          expiry: null,
          quantity: 50,
        });
      });
      await tick();
      await transaction(pool, (db) =>
        authorizeReplacement(db, com, receipt1.id, {
          version: receipt1.version,
          reason: 'Motivo interno confidencial reposición',
        }),
      );
      await tick();
      const reqMulti = await transaction(pool, (db) =>
        submitRequest(db, com, {
          centerId: center.id,
          destinationVersion: center.version,
          destinationConfirmed: true,
          situation: 'Segundo frente',
          justification: 'Abrigo y agua',
          duplicateReason: 'Nuevo sector',
          population: 90,
          lines: [
            { productId: 'agua', quantity: 15 },
            { productId: 'frazada', quantity: 12 },
          ],
        }),
      );
      await tick();
      const amended = await transaction(pool, (db) =>
        correctRequest(db, com, reqMulti.id, {
          version: reqMulti.version,
          population: 95,
          situation: 'Segundo frente ampliado',
          justification: 'Más familias',
          reason: 'Motivo confidencial corrección',
          lines: [
            { productId: 'agua', quantity: 25 },
            { productId: 'frazada', quantity: 12 },
          ],
        }),
      );
      await tick();
      const assignRet = await transaction(pool, (db) =>
        commit(db, ngo, reqMulti.id, {
          warehouseId: wh.id,
          version: amended.version,
          lines: [{ productId: 'frazada', quantity: 10 }],
        }),
      );
      const prepRet = await transaction(pool, (db) =>
        prepareAssignment(db, ngo, assignRet.id, { version: assignRet.version, confirmed: true }),
      );
      const dispRet = await transaction(pool, (db) =>
        claimDispatch(db, bri, assignRet.id, { version: prepRet.version, capacityConfirmed: true }),
      );
      const verRet = await transaction(pool, (db) =>
        verifyDispatchRoute(db, bri, dispRet.id, {
          version: dispRet.version,
          available: true,
          source: 'Campo',
          location: 'Vía',
        }),
      );
      const withRet = await transaction(pool, (db) =>
        withdrawDispatch(db, bri, dispRet.id, { version: verRet.version, complete: true }),
      );
      const askedRet = await transaction(pool, (db) =>
        askReturn(db, bri, dispRet.id, {
          version: withRet.version,
          location: 'Cruce secreto',
          reason: 'Motivo secreto devolución',
          lines: [{ productId: 'frazada', quantity: 4 }],
        }),
      );
      await transaction(pool, (db) =>
        acceptReturn(db, ngo, dispRet.id, {
          version: askedRet.version,
          returnId: askedRet.returnId,
          reason: 'Recibido parcial secreto',
        }),
      );
      const assignImp = await transaction(pool, (db) =>
        commit(db, ngo, req2.id, {
          warehouseId: wh.id,
          version: req2.version,
          lines: [{ productId: 'agua', quantity: 10 }],
        }),
      );
      const prepImp = await transaction(pool, (db) =>
        prepareAssignment(db, ngo, assignImp.id, { version: assignImp.version, confirmed: true }),
      );
      const dispImp = await transaction(pool, (db) =>
        claimDispatch(db, bri, assignImp.id, { version: prepImp.version, capacityConfirmed: true }),
      );
      await transaction(pool, (db) =>
        withdrawDispatch(db, bri, dispImp.id, {
          version: dispImp.version,
          complete: false,
          reason: 'Motivo secreto retiro imposible',
          lines: [{ productId: 'agua', quantity: 0 }],
        }),
      );

      assert.equal(reqMulti.code, 'ALV-00000003');
      assert.equal(dispRet.code, 'ENV-00000002');
      assert.equal(dispImp.code, 'ENV-00000003');

      // Multi-product request creates 2 separate rows for SOLICITUD_PRESENTADA and 2 for SOLICITUD_CORREGIDA
      const multiRows = await queryPublicTransactionsSql(pool, {
        q: reqMulti.code,
        category: 'solicitudes',
        pageSize: 20,
      });
      assert.equal(multiRows.items.length, 4);
      const frazadaOnly = await queryPublicTransactionsSql(pool, {
        q: 'frazada',
        category: 'solicitudes',
        pageSize: 20,
      });
      assert.equal(frazadaOnly.items.length, 2);
      assert.ok(frazadaOnly.items.every((item) => item.productName === 'Frazada'));

      // Incidencias includes REPOSICION_AUTORIZADA, RETIRO_IMPOSIBLE, and exact partial return (4, not 10)
      const incidents = await queryPublicTransactionsSql(pool, {
        category: 'incidencias',
        pageSize: 50,
      });
      const replacementRow = incidents.items.find((row) => row.type === 'REPOSICION_AUTORIZADA');
      assert.ok(replacementRow);
      assert.equal(replacementRow.actionLabel, 'Reposición solicitada');
      assert.equal(replacementRow.quantity, 2);
      assert.equal(replacementRow.productName, 'Agua potable');

      const acceptReturnRow = incidents.items.find((row) => row.type === 'ACCEPT_RETURN');
      assert.ok(acceptReturnRow);
      assert.equal(acceptReturnRow.actionLabel, 'Ayuda devuelta al almacén');
      assert.equal(acceptReturnRow.quantity, 4);

      const impossibleRow = incidents.items.find((row) => row.type === 'RETIRO_IMPOSIBLE');
      assert.ok(impossibleRow);
      assert.equal(impossibleRow.actionLabel, 'No se pudo recoger la ayuda');
      assert.equal(impossibleRow.category, 'incidencias');
      assert.equal(impossibleRow.quantity, 10);

      const trasladosAfter = await queryPublicTransactionsSql(pool, {
        category: 'traslados',
        pageSize: 50,
      });
      assert.equal(
        trasladosAfter.items.some((row) => row.type === 'RETIRO_IMPOSIBLE'),
        false,
      );

      const incidentsText = JSON.stringify(incidents);
      assert.ok(!/confidencial|secreto/.test(incidentsText));

      // Lote 1 regressions:
      // 1) Receipt document export uses ENV-00000001 public_code (not raw dispatch UUID)
      const doc = await receiptDocument(pool, com, receipt1.id, false);
      assert.equal(doc.code, dispatch1Code);

      // 2) reportIncident is rejected with 409 after a final receipt exists
      const {
        rows: [disp1Latest],
      } = await pool.query<{ version: number }>(
        'SELECT version FROM logistics.dispatches WHERE id=$1',
        [disp1.id],
      );
      await assert.rejects(
        () =>
          transaction(pool, (db) =>
            reportIncident(db, bri, disp1.id, {
              version: disp1Latest.version,
              kind: 'INTERRUPCION',
              location: 'Ruta',
              reason: 'Post-final',
            }),
          ),
        (err: unknown) => {
          const apiErr = err as { statusCode?: number; message?: string };
          return (
            apiErr?.statusCode === 409 &&
            Boolean(apiErr.message?.includes('recepción final confirmada'))
          );
        },
      );

      // 3) RETIRO_IMPOSIBLE dispatch keeps its planned lines in /api/public/track/:code
      const trackReq2 = await queryPublicTrackingSql(pool, req2.code);
      assert.ok(trackReq2);
      const impossibleDisp = trackReq2.dispatches.find((d) => d.code === dispImp.code);
      assert.ok(impossibleDisp);
      assert.equal(impossibleDisp.lines.length, 1);
      assert.equal(impossibleDisp.lines[0].quantity, 10);

      // 4) Authorized replacement frees waiting units and, once delivered conformingly, promotes req1 to 'delivered' with receiptConfirmedAt
      const req1WaitingCase = (await queryPublicCasesSql(pool, { q: req1.code })).items.find(
        (item) => item.code === req1.code,
      );
      assert.ok(req1WaitingCase);
      assert.equal(req1WaitingCase.unitsConfirmed, 18);
      assert.equal(req1WaitingCase.unitsDifferences, 0);
      assert.equal(req1WaitingCase.unitsWaiting, 2);
      assert.equal(req1WaitingCase.stageBucket, 'open');

      const assignRep = await transaction(pool, (db) =>
        commit(db, ngo, req1.id, {
          warehouseId: wh.id,
          version: req1.version,
          lines: [{ productId: 'agua', quantity: 2 }],
        }),
      );
      const prepRep = await transaction(pool, (db) =>
        prepareAssignment(db, ngo, assignRep.id, { version: assignRep.version, confirmed: true }),
      );
      const dispRep = await transaction(pool, (db) =>
        claimDispatch(db, bri, assignRep.id, { version: prepRep.version, capacityConfirmed: true }),
      );
      const verRep = await transaction(pool, (db) =>
        verifyDispatchRoute(db, bri, dispRep.id, {
          version: dispRep.version,
          available: true,
          source: 'Campo',
          location: 'Vía',
        }),
      );
      const withRep = await transaction(pool, (db) =>
        withdrawDispatch(db, bri, dispRep.id, { version: verRep.version, complete: true }),
      );
      await transaction(pool, (db) =>
        registerArrival(db, bri, dispRep.id, { version: withRep.version, location: 'Comunidad' }),
      );
      await tick();
      await transaction(pool, (db) =>
        receiveDispatch(db, com, dispRep.id, {
          version: 0,
          final: true,
          observation: 'Reposición completa',
          evidenceIds: [],
          lines: [{ productId: 'agua', conforming: 2, damaged: 0, wrong: 0, missing: 0 }],
        }),
      );
      const req1Done = (
        await queryPublicCasesSql(pool, { q: req1.code, stage: 'delivered' })
      ).items.find((item) => item.code === req1.code);
      assert.ok(req1Done, 'req1 should transition to delivered once replacement is confirmed');
      assert.equal(req1Done.state, 'ENTREGADA');
      assert.equal(req1Done.unitsConfirmed, 20);
      assert.equal(req1Done.unitsDifferences, 0);
      assert.equal(req1Done.unitsWaiting, 0);
      assert.ok(
        req1Done.receiptConfirmedAt,
        'receiptConfirmedAt should be populated after replacement',
      );

      // 5) Partial return (10 sent, 4 returned -> 6 active) reports 6 in attention (no phantom 4) before AND after final receipt
      const reqMultiBeforeReceipt = (
        await queryPublicCasesSql(pool, { q: reqMulti.code })
      ).items.find((item) => item.code === reqMulti.code);
      assert.ok(reqMultiBeforeReceipt);
      assert.equal(reqMultiBeforeReceipt.unitsInAttention, 6);
      assert.equal(reqMultiBeforeReceipt.unitsWaiting, 31); // 25 agua + (12 - 6) frazada

      await transaction(pool, (db) =>
        registerArrival(db, bri, dispRet.id, {
          version: askedRet.version + 1,
          location: 'Comunidad',
        }),
      );
      // Partial receipt with damage (3 conforming + 1 damaged), followed by final receipt with 0 new damage (2 conforming)
      const partRet = await transaction(pool, (db) =>
        receiveDispatch(db, com, dispRet.id, {
          version: 0,
          final: false,
          observation: 'Conteo parcial',
          evidenceIds: [],
          lines: [
            {
              productId: 'frazada',
              conforming: 3,
              damaged: 1,
              wrong: 0,
              missing: 0,
              reason: '1 dañada',
            },
          ],
        }),
      );
      const partialSummary = await queryPublicSummarySql(pool);
      assert.equal(partialSummary.totals.unitsDelivered, 20);
      assert.equal(partialSummary.totals.unitsUnderVerification, 3);
      assert.equal(partialSummary.totals.requestsInProgress, 1);
      assert.equal((await queryPublicTrackingSql(pool, reqMulti.code))?.unitsDelivered, 0);
      await tick();
      await transaction(pool, (db) =>
        receiveDispatch(db, com, dispRet.id, {
          version: partRet.version,
          final: true,
          observation: 'Cierre sin nuevos daños',
          evidenceIds: [],
          lines: [{ productId: 'frazada', conforming: 2, damaged: 0, wrong: 0, missing: 0 }],
        }),
      );

      const reqMultiAfterReceipt = (
        await queryPublicCasesSql(pool, { q: reqMulti.code })
      ).items.find((item) => item.code === reqMulti.code);
      assert.ok(reqMultiAfterReceipt);
      assert.equal(reqMultiAfterReceipt.unitsConfirmed, 5);
      assert.equal(reqMultiAfterReceipt.unitsDifferences, 1);
      assert.equal(reqMultiAfterReceipt.unitsInAttention, 0);
      assert.equal(reqMultiAfterReceipt.unitsWaiting, 31);

      const retDeliveryMovements = await queryPublicTransactionsSql(pool, {
        q: dispRet.code,
        category: 'entregas',
        pageSize: 10,
      });
      const finalRetMove = retDeliveryMovements.items.find(
        (m) => m.type === 'RECEPCION_CON_OBSERVACIONES',
      );
      assert.ok(finalRetMove);
      assert.equal(finalRetMove.actionLabel, 'Con observaciones');
      assert.equal(finalRetMove.quantity, 5);
      assert.equal(finalRetMove.observations, 1);
      assert.equal(finalRetMove.productName, 'Frazada');
      const partialRetMove = retDeliveryMovements.items.find((m) => m.type === 'RECEPCION_PARCIAL');
      assert.ok(partialRetMove);
      assert.match(partialRetMove.summary, /3 de 6 Frazada verificados · 1 con observaciones/);

      // 6) 100%-damaged delivery stays pending without an active load and is not counted in requestsAttended
      const reqDamaged = await transaction(pool, (db) =>
        submitRequest(db, com, {
          centerId: center.id,
          destinationVersion: center.version,
          destinationConfirmed: true,
          situation: 'Lote dañado prueba',
          justification: 'Prueba 100% dañado',
          duplicateReason: 'Sector prueba',
          population: 40,
          lines: [{ productId: 'agua', quantity: 5 }],
        }),
      );
      const assignDam = await transaction(pool, (db) =>
        commit(db, ngo, reqDamaged.id, {
          warehouseId: wh.id,
          version: reqDamaged.version,
          lines: [{ productId: 'agua', quantity: 5 }],
        }),
      );
      const prepDam = await transaction(pool, (db) =>
        prepareAssignment(db, ngo, assignDam.id, { version: assignDam.version, confirmed: true }),
      );
      const dispDam = await transaction(pool, (db) =>
        claimDispatch(db, bri, assignDam.id, { version: prepDam.version, capacityConfirmed: true }),
      );
      const verDam = await transaction(pool, (db) =>
        verifyDispatchRoute(db, bri, dispDam.id, {
          version: dispDam.version,
          available: true,
          source: 'Campo',
          location: 'Vía',
        }),
      );
      const withDam = await transaction(pool, (db) =>
        withdrawDispatch(db, bri, dispDam.id, { version: verDam.version, complete: true }),
      );
      await transaction(pool, (db) =>
        registerArrival(db, bri, dispDam.id, { version: withDam.version, location: 'Comunidad' }),
      );
      await transaction(pool, (db) =>
        receiveDispatch(db, com, dispDam.id, {
          version: 0,
          final: true,
          observation: 'Todo dañado',
          evidenceIds: [],
          lines: [
            {
              productId: 'agua',
              conforming: 0,
              damaged: 5,
              wrong: 0,
              missing: 0,
              reason: 'Contaminado',
            },
          ],
        }),
      );
      const damCase = (await queryPublicCasesSql(pool, { q: reqDamaged.code })).items.find(
        (item) => item.code === reqDamaged.code,
      );
      assert.ok(damCase);
      assert.equal(damCase.stageBucket, 'open');
      assert.equal(damCase.progressPercent, 0);
      assert.equal((await queryPublicTrackingSql(pool, reqDamaged.code))?.progressPercent, 0);
      const beforeInactive = (await queryPublicSummarySql(pool)).totals;
      await pool.query(`INSERT INTO org.organizations (kind,name,district_code,active)
        VALUES ('ONG','Inactiva','200104',false), ('BRI','Inactiva','200104',false)`);
      const afterInactive = (await queryPublicSummarySql(pool)).totals;
      assert.equal(afterInactive.organizationsActive, beforeInactive.organizationsActive);
      assert.equal(afterInactive.brigadesActive, beforeInactive.brigadesActive);
      assert.equal(afterInactive.requestsAttended, 1);
      assert.equal(afterInactive.requestsInProgress, 0);
      assert.equal(afterInactive.requestsOpen, 3);
      assert.equal(damCase.unitsDifferences, 5);
      assert.equal(damCase.unitsConfirmed, 0);

      // 7) Case-insensitive /api/public/track/:code resolves and shares canonical cache key
      const lowerTrackRes = await app.inject({
        method: 'GET',
        url: `/api/public/track/${req1.code.toLowerCase()}`,
      });
      const upperTrackRes = await app.inject({
        method: 'GET',
        url: `/api/public/track/${req1.code}`,
      });
      assert.equal(lowerTrackRes.statusCode, 200);
      assert.equal(lowerTrackRes.headers.etag, upperTrackRes.headers.etag);
      const missingConditional = await app.inject({
        method: 'GET',
        url: '/api/public/track/ALV-ZZZZZZZZ',
        headers: { 'if-none-match': '*' },
      });
      assert.equal(missingConditional.statusCode, 404);
      const existingConditional = await app.inject({
        method: 'GET',
        url: `/api/public/track/${req1.code}`,
        headers: { 'if-none-match': '*' },
      });
      assert.equal(existingConditional.statusCode, 304);

      const oldRequest = 'ALV-' + 'A'.repeat(32);
      const oldDispatch = 'ENV-ABC234';
      await pool.query(
        `INSERT INTO logistics.public_code_aliases(alias,request_code,dispatch_code)
        VALUES ($1,$2,NULL),($3,NULL,$4)`,
        [oldRequest, req1.code, oldDispatch, dispatch1Code],
      );
      const legacy = await queryPublicTrackingSql(pool, oldDispatch);
      assert.equal(legacy?.code, req1.code);
      assert.equal(legacy?.queriedCode, oldDispatch);
      assert.equal(legacy?.focusedDispatchCode, dispatch1Code);
      assert.equal((await queryPublicTrackingSql(pool, oldRequest))?.code, req1.code);
      assert.equal((await queryPublicCasesSql(pool, { q: oldDispatch })).items[0]?.code, req1.code);
      const legacyScope = await getScope(
        '/api/public/track/' + oldRequest + '/movements?dispatch=' + oldDispatch + '&sort=oldest',
      );
      assert.equal(legacyScope.statusCode, 200);
      const oldestBody = await getScope(
        '/api/public/track/' + req1.code + '/movements?sort=oldest&pageSize=20',
      );
      assert.equal(oldestBody.statusCode, 200);
      const oldestItems = oldestBody.json().items as Array<{ at: string; type: string }>;
      assert.ok(oldestItems.length >= 2);
      assert.equal(oldestItems[0].type, 'SOLICITUD_PRESENTADA');
      assert.ok(Date.parse(oldestItems[0].at) <= Date.parse(oldestItems.at(-1)!.at));

      // Public track & movements exports (PDF + Excel with embedded QR, no private org names)
      const trackPdfRes = await app.inject({
        method: 'GET',
        url: `/api/public/track/${req1.code}/export?format=pdf`,
      });
      assert.equal(trackPdfRes.statusCode, 200);
      assert.equal(trackPdfRes.headers['content-type'], 'application/pdf');
      assert.match(
        String(trackPdfRes.headers['content-disposition']),
        new RegExp(`filename="alivia-${req1.code}-\\d{4}-\\d{2}-\\d{2}\\.pdf"`),
      );
      assert.equal(trackPdfRes.rawPayload.subarray(0, 5).toString('utf8'), '%PDF-');

      const trackXlsxRes = await app.inject({
        method: 'GET',
        url: `/api/public/track/${oldDispatch}/export?format=xlsx&sort=oldest`,
      });
      assert.equal(trackXlsxRes.statusCode, 200);
      assert.equal(
        trackXlsxRes.headers['content-type'],
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      assert.match(
        String(trackXlsxRes.headers['content-disposition']),
        new RegExp(`filename="alivia-${dispatch1Code}-\\d{4}-\\d{2}-\\d{2}\\.xlsx"`),
      );
      const { default: ExcelJS } = await import('exceljs');
      const envWb = new ExcelJS.Workbook();
      await envWb.xlsx.load(trackXlsxRes.rawPayload as unknown as ArrayBuffer);
      assert.deepEqual(
        envWb.worksheets.map((ws) => ws.name),
        ['Envío', 'Bitácora'],
      );
      assert.equal(envWb.model.media.length, 1);

      const missingExportRes = await app.inject({
        method: 'GET',
        url: '/api/public/track/ALV-ZZZZZZZZ/export?format=pdf',
      });
      assert.equal(missingExportRes.statusCode, 404);

      const movXlsxRes = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=xlsx&category=entregas&from=2026-01-01&to=2026-12-31',
      });
      assert.equal(movXlsxRes.statusCode, 200);
      assert.match(
        String(movXlsxRes.headers['content-disposition']),
        /filename="alivia-movimientos-entregas-del-2026-01-01-al-2026-12-31\.xlsx"/,
      );
      const movWb = new ExcelJS.Workbook();
      await movWb.xlsx.load(movXlsxRes.rawPayload as unknown as ArrayBuffer);
      assert.equal(movWb.model.media.length, 1);
      // Verify private NGO / brigade names never leak into public Excel export
      let leaked = false;
      movWb.getWorksheet('Movimientos')?.eachRow((row) => {
        const text = JSON.stringify(row.values);
        if (text.includes('ONG Norte') || text.includes('Brigada Norte')) leaked = true;
      });
      assert.equal(leaked, false);

      const movPdfRes = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=pdf&category=entregas',
      });
      assert.equal(movPdfRes.statusCode, 200);
      assert.equal(movPdfRes.headers['content-type'], 'application/pdf');
      assert.equal(movPdfRes.rawPayload.subarray(0, 5).toString('utf8'), '%PDF-');

      // Exports must never look complete after the row cap has been reached.
      await pool.query(
        `INSERT INTO audit.events(actor_role,event_type,entity_id,request_id,public_category)
        SELECT 'COM','SOLICITUD_PRESENTADA',$1,$1,'solicitudes' FROM generate_series(1,5001)`,
        [req2.id],
      );
      const tooManyCsv = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=csv',
      });
      assert.equal(tooManyCsv.statusCode, 422);
      assert.match(tooManyCsv.json().error, /5\.000/);
      assert.equal(tooManyCsv.headers['content-disposition'], undefined);

      const tooManyXlsx = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=xlsx',
      });
      assert.equal(tooManyXlsx.statusCode, 422);
      assert.match(tooManyXlsx.json().error, /5\.000/);

      const tooManyPdf = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?format=pdf',
      });
      assert.equal(tooManyPdf.statusCode, 422);
      assert.match(tooManyPdf.json().error, /1\.000/);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);
