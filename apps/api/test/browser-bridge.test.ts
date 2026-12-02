import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { buildApp } from '../src/app.ts';
import { connect, type Pool } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';
// @ts-expect-error Document generator is shared with V1 report helpers.
import { manifest } from '../src/documents.mjs';
// @ts-expect-error View projection is shared between SQLite and PostgreSQL browser bridge.
import { view } from '../src/model.mjs';

const secret = 'test-invitation-secret-with-more-than-thirty-two-bytes';
const setupToken = 'test-setup-token-with-more-than-thirty-two-bytes';
const dummyPool = {
  query: async () => ({ rows: [], rowCount: 0 }),
  connect: async () => {
    throw new Error('BD no conectada en prueba unitaria.');
  },
} as unknown as Pool;

test('OpenAPI oculta rutas /api/* del puente y /docs responde 404 cuando docsEnabled=false', async () => {
  const hiddenApp = await buildApp({
    pool: dummyPool,
    origin: 'https://alivia.example.org',
    invitationSecret: secret,
    docsEnabled: false,
    trustProxy: true,
  });
  try {
    const docsRes = await hiddenApp.inject({ method: 'GET', url: '/docs' });
    assert.equal(docsRes.statusCode, 404);
    const jsonRes = await hiddenApp.inject({ method: 'GET', url: '/docs/json' });
    assert.equal(jsonRes.statusCode, 404);

    const csrfRes = await hiddenApp.inject({
      method: 'POST',
      url: '/api/v2/auth/login',
      headers: {
        'content-type': 'application/json',
        'sec-fetch-site': 'cross-site',
      },
      payload: { username: 'nadie', password: 'PasswordSeguro123!' },
    });
    assert.equal(csrfRes.statusCode, 403);
    assert.equal(
      csrfRes.headers['strict-transport-security'],
      'max-age=31536000; includeSubDomains',
    );
    assert.equal(csrfRes.headers['x-frame-options'], 'DENY');
    assert.match(String(csrfRes.headers['permissions-policy']), /geolocation=\(self\)/);
  } finally {
    await hiddenApp.close();
  }

  const openApp = await buildApp({
    pool: dummyPool,
    origin: 'http://127.0.0.1:4191',
    invitationSecret: secret,
    docsEnabled: true,
  });
  try {
    const specRes = await openApp.inject({ method: 'GET', url: '/docs/json' });
    assert.equal(specRes.statusCode, 200);
    const spec = specRes.json() as { paths: Record<string, unknown> };
    const paths = Object.keys(spec.paths);
    assert.ok(paths.some((p) => p.startsWith('/api/v2/')));
    const leaked = paths.filter((p) => p.startsWith('/api/') && !p.startsWith('/api/v2/'));
    assert.deepEqual(leaked, []);
  } finally {
    await openApp.close();
  }
});

test('manifest neutraliza Formula Injection en celdas Excel', async () => {
  const buffer = await manifest(
    {
      ngos: [{ id: 'n1', name: '=HYPERLINK("http://evil.test","clic")' }],
      warehouses: [{ id: 'w1', name: '+SUM(1,2)' }],
      brigades: [{ id: 'b1', name: '@CMD' }],
      products: [{ id: 'agua', name: '-1+1', unit: 'litros' }],
      communes: [],
    },
    {
      code: 'ALV-1',
      ngoId: 'n1',
      warehouseId: 'w1',
      brigadeId: 'b1',
      withdrawnAt: '2026-12-01T10:00:00.000Z',
      destination: { name: '=1+1', reference: 'Ref', position: [-5.2, -80.6] },
      lines: [{ productId: 'agua', quantity: 5 }],
    },
    { confirmedAt: '2026-12-01T11:00:00.000Z' },
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet('Manifiesto')!;
  const values: string[] = [];
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      if (typeof cell.value === 'string') values.push(cell.value);
    });
  });
  assert.ok(values.some((v) => v.startsWith("'=HYPERLINK")));
  assert.ok(values.some((v) => v.startsWith("'+SUM")));
  assert.ok(values.some((v) => v.startsWith("'@CMD")));
  assert.ok(values.some((v) => v.startsWith("'-1+1")));
});

test('view() recorta contacto de organizaciones no vinculadas para ONG y BRI', () => {
  const snapshot = {
    products: [{ id: 'agua', name: 'Agua', unit: 'litros', category: 'Agua', expires: false }],
    emergencies: [],
    communes: [
      {
        id: 'com-open',
        name: 'Comunidad Sin Vinculo',
        zone: 'Piura',
        contact: '999-111-222',
        position: [-5.2, -80.6],
      },
      {
        id: 'com-linked',
        name: 'Comunidad Vinculada',
        zone: 'Piura',
        contact: '999-333-444',
        position: [-5.21, -80.61],
      },
    ],
    ngos: [{ id: 'ngo-1', name: 'ONG A', short: 'ONG A', contact: '988-000-111' }],
    brigades: [
      { id: 'bri-1', name: 'Brigada Propia', contact: '977-111-111', active: true },
      { id: 'bri-other', name: 'Brigada Ajena', contact: '977-222-222', active: true },
    ],
    warehouses: [{ id: 'w-1', ngoId: 'ngo-1', name: 'Almacén 1', position: [-5.2, -80.6] }],
    requests: [
      {
        id: 'req-open',
        code: 'ALV-1',
        communeId: 'com-open',
        emergencyId: null,
        population: 10,
        situation: 'Agua',
        justification: 'Corte',
        createdAt: '2026-12-01T10:00:00Z',
        lines: [{ productId: 'agua', quantity: 5 }],
      },
      {
        id: 'req-linked',
        code: 'ALV-2',
        communeId: 'com-linked',
        emergencyId: null,
        population: 10,
        situation: 'Agua',
        justification: 'Corte',
        createdAt: '2026-12-01T10:00:00Z',
        lines: [{ productId: 'agua', quantity: 5 }],
      },
    ],
    proposals: [],
    assignments: [
      {
        id: 'a-1',
        requestId: 'req-linked',
        ngoId: 'ngo-1',
        warehouseId: 'w-1',
        state: 'RESERVADA',
        lines: [{ productId: 'agua', quantity: 5, released: 0, allocations: [] }],
      },
    ],
    dispatches: [],
    receipts: [],
    lots: [],
    caps: {},
    audit: [],
    users: [],
    loginAliases: [],
    memberships: [],
    ngoMemberships: [],
    brigadeMemberships: [],
    admissions: [],
    ngoAdmissions: [],
    brigadeAdmissions: [],
    invitations: [],
    ngoInvitations: [],
    responderInvitations: [],
    graph: { nodes: [], edges: [] },
  };
  const ngoView = view(snapshot, { id: 'u-ngo', name: 'ONG', role: 'ONG', entityId: 'ngo-1' });
  const openCommune = ngoView.communes.find((c: { id: string }) => c.id === 'com-open');
  const linkedCommune = ngoView.communes.find((c: { id: string }) => c.id === 'com-linked');
  assert.equal(openCommune.contact, undefined);
  assert.equal(linkedCommune.contact, '999-333-444');
});

const databaseUrl = process.env.ALIVIA_TEST_DATABASE_URL;
test(
  'puente /api/* sobre PostgreSQL: sin invitationToken en idempotency, preview con nombres y ADD_LOGIN_ACCESS protegido',
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    const tempDb = 'alivia_bridge_' + randomUUID().replaceAll('-', '').slice(0, 16);
    const system = connect(url.href, { max: 2 });
    await system.query('CREATE DATABASE ' + tempDb);
    url.pathname = '/' + tempDb;
    const pool = connect(url.href, { max: 4 });
    await migrate(pool);
    const app = await buildApp({
      pool,
      origin: 'http://127.0.0.1:4191',
      invitationSecret: secret,
      setupToken,
      adminUsername: 'admin_bridge',
      docsEnabled: false,
    });
    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          token: setupToken,
          name: 'Admin Puente',
          password: 'PasswordSeguroPuente123!',
        },
      });
      assert.equal(setupRes.statusCode, 200);
      const adminCookie = setupRes.headers['set-cookie']?.toString().split(';')[0] ?? '';

      const inviteKey = randomUUID();
      const inviteRes = await app.inject({
        method: 'POST',
        url: '/api/action',
        headers: {
          cookie: adminCookie,
          'x-request-id': inviteKey,
        },
        payload: {
          type: 'INVITE_NGO',
          payload: { username: 'ong_invitada_segura' },
        },
      });
      assert.equal(inviteRes.statusCode, 200);
      const inviteBody = inviteRes.json() as { id: string; invitationToken?: string };
      assert.ok(inviteBody.invitationToken, 'La respuesta HTTP debe devolver invitationToken');

      const stored = await pool.query<{ response: Record<string, unknown> }>(
        'SELECT response FROM audit.idempotency WHERE key=$1',
        [inviteKey],
      );
      assert.equal(stored.rows[0]?.response?.invitationToken, undefined);

      const previewRes = await app.inject({
        method: 'POST',
        url: '/api/invitations/preview',
        payload: { token: inviteBody.invitationToken },
      });
      assert.equal(previewRes.statusCode, 200);
      assert.equal(previewRes.json().kind, 'NGO');

      const attackerReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Cuenta Tercero',
          username: 'cuenta_tercero_1',
          password: 'PasswordTercero123!',
          accessType: 'COM',
        },
      });
      assert.equal(attackerReg.statusCode, 200);
      const attackerCookie = attackerReg.headers['set-cookie']?.toString().split(';')[0] ?? '';

      const hijackRes = await app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie: attackerCookie, 'x-request-id': randomUUID() },
        payload: {
          type: 'ADD_LOGIN_ACCESS',
          payload: { accessType: 'ONG', username: 'ong_invitada_segura' },
        },
      });
      assert.equal(hijackRes.statusCode, 409);

      const okAlias = await app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie: attackerCookie, 'x-request-id': randomUUID() },
        payload: {
          type: 'ADD_LOGIN_ACCESS',
          payload: { accessType: 'ONG', username: 'alias_ong_unico' },
        },
      });
      assert.equal(okAlias.statusCode, 200);

      const dupAlias = await app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie: attackerCookie, 'x-request-id': randomUUID() },
        payload: {
          type: 'ADD_LOGIN_ACCESS',
          payload: { accessType: 'ONG', username: 'alias_ong_segundo' },
        },
      });
      assert.equal(dupAlias.statusCode, 409);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);

test(
  'pulido pre-producción: contraseñas 8/12, autocompletado Piura, ADD_STOCK_BATCH y apoyo directo sin stock con tope anti-desbalance',
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    const tempDb = 'alivia_preprod_' + randomUUID().replaceAll('-', '').slice(0, 16);
    const system = connect(url.href, { max: 2 });
    await system.query('CREATE DATABASE ' + tempDb);
    url.pathname = '/' + tempDb;
    const pool = connect(url.href, { max: 4 });
    await migrate(pool);
    const app = await buildApp({
      pool,
      origin: 'http://127.0.0.1:4191',
      invitationSecret: secret,
      setupToken,
      adminUsername: 'admin_preprod',
      docsEnabled: false,
    });
    const action = (cookie: string, type: string, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie, 'x-request-id': randomUUID() },
        payload: { type, payload },
      });
    try {
      // 1. Admin setup rejects 8-char password (requires >= 12)
      const weakAdmin = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { token: setupToken, name: 'Admin', password: 'Piura#26' },
      });
      assert.equal(weakAdmin.statusCode, 422);

      const okAdmin = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { token: setupToken, name: 'Admin Preprod', password: 'AdminPreprodSegura2026!' },
      });
      assert.equal(okAdmin.statusCode, 200);
      const adminCookie = okAdmin.headers['set-cookie']?.toString().split(';')[0] ?? '';

      // 2. Operational passwords: reject 7 chars, reject trivial 8 chars, accept strong 8 chars
      const shortOp = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: { name: 'Corto', username: 'user_corto', password: 'Abc#123', accessType: 'COM' },
      });
      assert.equal(shortOp.statusCode, 422);

      const weakOp = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: { name: 'Debil', username: 'user_debil', password: '12345678', accessType: 'COM' },
      });
      assert.equal(weakOp.statusCode, 422);

      const comReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Comunidad Test',
          username: 'com_preprod',
          password: 'Piura#26',
          accessType: 'COM',
        },
      });
      assert.equal(comReg.statusCode, 200);
      const comCookie = comReg.headers['set-cookie']?.toString().split(';')[0] ?? '';

      const ongReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'ONG Test',
          username: 'ong_preprod',
          password: 'Piura#27',
          accessType: 'ONG',
        },
      });
      assert.equal(ongReg.statusCode, 200);
      const ongCookie = ongReg.headers['set-cookie']?.toString().split(';')[0] ?? '';

      const briReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Brigada Test',
          username: 'bri_preprod',
          password: 'Piura#28',
          accessType: 'BRI',
        },
      });
      assert.equal(briReg.statusCode, 200);
      const briCookie = briReg.headers['set-cookie']?.toString().split(';')[0] ?? '';

      // 3. Territory search & reverse locate in Piura
      const searchRes = await app.inject({
        method: 'GET',
        url: '/api/territory/search?q=catacaos',
      });
      assert.equal(searchRes.statusCode, 200);
      const catacaos = searchRes.json().items[0];
      assert.equal(catacaos.districtCode, '200105');

      const locateRes = await app.inject({
        method: 'GET',
        url: '/api/territory/locate?lat=-5.268&lng=-80.678',
      });
      assert.equal(locateRes.statusCode, 200);
      assert.equal(locateRes.json().area?.districtCode, '200105');

      const areaPayload = {
        countryCode: 'PE',
        departmentCode: '20',
        provinceCode: '2001',
        districtCode: '200105',
        catalogVersion: catacaos.catalogVersion,
      };

      // 4. Submit & approve COM, ONG, BRI — sessions activate automatically without re-login
      const comAdm = await action(comCookie, 'SUBMIT_COMMUNITY', {
        name: 'A.H. Campo Verde',
        zone: 'Catacaos',
        population: 80,
        position: [-5.268, -80.678],
        reference: 'Frente a la plaza',
        locationConfirmed: true,
        administrativeArea: areaPayload,
      });
      assert.equal(comAdm.statusCode, 200);
      assert.equal(
        (await action(adminCookie, 'REVIEW_ADMISSION', { id: comAdm.json().id, approve: true }))
          .statusCode,
        200,
      );

      const ongAdm = await action(ongCookie, 'SUBMIT_NGO', {
        name: 'ONG Solidaria',
        contact: '999888777',
        administrativeArea: areaPayload,
      });
      assert.equal(ongAdm.statusCode, 200);
      assert.equal(
        (await action(adminCookie, 'REVIEW_NGO', { id: ongAdm.json().id, approve: true }))
          .statusCode,
        200,
      );

      const briAdm = await action(briCookie, 'SUBMIT_BRIGADE', {
        name: 'Brigada Carita Feliz',
        contact: '988777666',
        zone: 'Piura',
        administrativeArea: areaPayload,
      });
      assert.equal(briAdm.statusCode, 200);
      assert.equal(
        (await action(adminCookie, 'REVIEW_BRIGADE', { id: briAdm.json().id, approve: true }))
          .statusCode,
        200,
      );

      // Verify auto-activated session roles immediately
      assert.equal(
        (
          await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: comCookie } })
        ).json().user.role,
        'COM',
      );
      assert.equal(
        (
          await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: ongCookie } })
        ).json().user.role,
        'ONG',
      );
      assert.equal(
        (
          await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: briCookie } })
        ).json().user.role,
        'BRI',
      );

      // 5. ONG creates warehouse & runs ADD_STOCK_BATCH for non-carpa items (leaving carpa stock at 0!)
      const whRes = await action(ongCookie, 'SAVE_WAREHOUSE', {
        name: 'Almacén Piura Norte',
        position: [-5.268, -80.678],
        reference: 'Av. Principal 100',
        locationConfirmed: true,
      });
      assert.equal(whRes.statusCode, 200);
      const warehouseId = whRes.json().id as string;

      const batchRes = await action(ongCookie, 'ADD_STOCK_BATCH', {
        warehouseId,
        items: [
          { productId: 'frazada', quantity: 25, expiry: null },
          { productId: 'agua', quantity: 40, expiry: '2028-06-30' },
        ],
      });
      assert.equal(batchRes.statusCode, 200);

      // 6. Community creates request for 4 carpas
      const reqRes = await action(comCookie, 'CREATE_REQUEST', {
        lines: [{ productId: 'carpa', quantity: 4 }],
        population: 80,
        situation: 'Lluvias fuertes',
        justification: 'Techos dañados',
        destinationVersion: 1,
        destinationConfirmed: true,
      });
      assert.equal(reqRes.statusCode, 200);
      const requestId = reqRes.json().id as string;

      // 7. Over-donation cap rejects absurd quantity (50 > maxAllowed(4, 4) = 9)
      const absurdCommit = await action(ongCookie, 'COMMIT_SUPPORT', {
        id: requestId,
        version: 1,
        warehouseId,
        allowDirect: true,
        lines: [{ productId: 'carpa', quantity: 50 }],
      });
      assert.equal(absurdCommit.statusCode, 409);

      // 8. Direct commitment WITHOUT warehouse stock (0 carpas in stock) with +2 rational extra (6 <= 9)
      const directCommit = await action(ongCookie, 'COMMIT_SUPPORT', {
        id: requestId,
        version: 1,
        warehouseId,
        allowDirect: true,
        lines: [{ productId: 'carpa', quantity: 6 }],
      });
      assert.equal(directCommit.statusCode, 200);
      const assignmentId = directCommit.json().id as string;

      // Verify pending is clamped to 0 (never negative) and direct_quantity = 6
      const balRow = await pool.query<{ pending: number; committed: number }>(
        'SELECT pending::int, committed::int FROM logistics.request_balances WHERE request_id=$1',
        [requestId],
      );
      assert.deepEqual(balRow.rows[0], { pending: 0, committed: 6 });

      // 9. Full confirmation chain: ONG prepare -> Brigade claim + route + withdraw + arrive -> Community receive
      assert.equal(
        (
          await action(ongCookie, 'PREPARE_DELIVERY', {
            id: assignmentId,
            version: 1,
            confirmed: true,
          })
        ).statusCode,
        200,
      );
      const claimRes = await action(briCookie, 'CLAIM_DELIVERY', {
        id: assignmentId,
        version: 2,
        capacityConfirmed: true,
      });
      assert.equal(claimRes.statusCode, 200);
      const dispatchId = claimRes.json().id as string;

      assert.equal(
        (
          await action(briCookie, 'VERIFY_ROUTE', {
            id: dispatchId,
            version: 1,
            available: true,
            source: 'En campo',
            location: 'Catacaos',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (await action(briCookie, 'WITHDRAW', { id: dispatchId, version: 2, complete: true }))
          .statusCode,
        200,
      );
      assert.equal(
        (
          await action(briCookie, 'ARRIVE', {
            id: dispatchId,
            version: 3,
            location: 'Frente a la plaza',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(comCookie, 'RECEIVE', {
            id: dispatchId,
            version: 0,
            final: true,
            observation: 'Recibidas 6 carpas completas',
            lines: [
              { productId: 'carpa', conforming: 6, damaged: 0, wrong: 0, missing: 0, reason: '' },
            ],
          })
        ).statusCode,
        200,
      );
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);
