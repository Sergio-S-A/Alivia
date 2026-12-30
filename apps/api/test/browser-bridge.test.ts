import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { buildApp } from '../src/app.ts';
import { createExportLimiter, createLoginGuard } from '../src/infra/security.ts';
import { connect, type Pool } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';
// @ts-expect-error Document generator is shared with V1 report helpers.
import { manifest } from '../src/documents.mjs';
// @ts-expect-error View projection used by the unified browser API.
import { view } from '../src/browser/projection.mjs';

const secret = 'test-invitation-secret-with-more-than-thirty-two-bytes';
const setupToken = 'test-setup-token-with-more-than-thirty-two-bytes';
const dummyPool = {
  query: async () => ({ rows: [], rowCount: 0 }),
  connect: async () => {
    throw new Error('BD no conectada en prueba unitaria.');
  },
} as unknown as Pool;

test('API unificada: /docs y /api/v2/* responden 404 y CSRF/cabeceras de seguridad protegen /api/*', async () => {
  const app = await buildApp({
    pool: dummyPool,
    origin: 'https://alivia.example.org',
    invitationSecret: secret,
    trustProxy: true,
  });
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/docs' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: '/docs/json' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: '/api/v2/health' })).statusCode, 404);

    const csrfRes = await app.inject({
      method: 'POST',
      url: '/api/login',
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
    assert.equal(csrfRes.headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(csrfRes.headers['cross-origin-resource-policy'], 'same-origin');
    assert.match(String(csrfRes.headers['permissions-policy']), /geolocation=\(self\)/);
  } finally {
    await app.close();
  }
});

test('API unificada: loginGuard responde 429 con Retry-After y exportLimiter devuelve 503 al saturarse', async () => {
  const loginGuard = createLoginGuard({ maxFailuresPerIp: 2, accountThreshold: 2 });
  const exportLimiter = createExportLimiter({ maxConcurrent: 0, retryAfterSec: 7 });
  const app = await buildApp({
    pool: dummyPool,
    origin: 'https://alivia.example.org',
    invitationSecret: secret,
    trustProxy: true,
    loginGuard,
    exportLimiter,
  });
  try {
    for (let i = 0; i < 2; i++) {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'superadmin', password: 'PasswordIncorrecto123!' },
      });
      assert.equal(failRes.statusCode, 401);
    }
    const throttled = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { username: 'superadmin', password: 'PasswordIncorrecto123!' },
    });
    assert.equal(throttled.statusCode, 429);
    assert.ok(Number(throttled.headers['retry-after']) >= 1);

    const busyExport = await app.inject({
      method: 'GET',
      url: '/api/public/transactions?format=pdf',
    });
    assert.equal(busyExport.statusCode, 503);
    assert.equal(busyExport.headers['retry-after'], '7');
  } finally {
    await app.close();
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

test(
  'gestores administrativos delegados (OPERATOR): límites estrictos, privacidad y pestaña Actividad de ROOT',
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    const tempDb = 'alivia_oper_' + randomUUID().replaceAll('-', '').slice(0, 16);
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
      adminUsername: 'root_titular',
    });
    const cookieOf = (res: { headers: Record<string, unknown> }) =>
      String(res.headers['set-cookie'] ?? '').split(';')[0];
    const action = (cookie: string, type: string, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie, 'x-request-id': randomUUID() },
        payload: { type, payload },
      });
    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/territory/search?q=catacaos',
    });
    const catacaos = searchRes.json().items[0];
    const area = {
      countryCode: 'PE',
      departmentCode: '20',
      provinceCode: '2001',
      districtCode: '200105',
      catalogVersion: catacaos.catalogVersion,
    };
    try {
      // 1. Setup ROOT titular
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          token: setupToken,
          name: 'Sergio Titular',
          password: 'PasswordTitularSuper123!',
        },
      });
      assert.equal(setupRes.statusCode, 200);
      assert.equal(setupRes.json().user.adminLevel, 'ROOT');
      const rootCookie = cookieOf(setupRes);

      // 2. ROOT invites two operators; operator token must NOT be persisted in audit.idempotency
      const invKey = randomUUID();
      const invOp1 = await app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie: rootCookie, 'x-request-id': invKey },
        payload: { type: 'INVITE_OPERATOR', payload: { username: 'gestor.uno' } },
      });
      assert.equal(invOp1.statusCode, 200);
      const op1Token = invOp1.json().invitationToken as string;
      assert.ok(op1Token);
      const storedOpInv = await pool.query<{ response: Record<string, unknown> }>(
        'SELECT response FROM audit.idempotency WHERE key=$1',
        [invKey],
      );
      assert.equal(storedOpInv.rows[0]?.response?.invitationToken, undefined);

      // Preview returns ADMIN_OPERATOR
      const previewOp1 = await app.inject({
        method: 'POST',
        url: '/api/invitations/preview',
        payload: { token: op1Token },
      });
      assert.equal(previewOp1.statusCode, 200);
      assert.equal(previewOp1.json().kind, 'ADMIN_OPERATOR');
      assert.equal(previewOp1.json().accessType, 'ADMIN');
      assert.equal(previewOp1.json().adminLevel, 'OPERATOR');

      // Short password (<12 chars) rejected for operator
      const shortPwRes = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Ana Gestora',
          username: 'gestor.uno',
          password: 'Corta123!',
          accessType: 'ADMIN',
          invitationToken: op1Token,
        },
      });
      assert.equal(shortPwRes.statusCode, 422);

      // Valid 12+ char password activates operator
      const regOp1 = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Ana Gestora',
          username: 'gestor.uno',
          password: 'ClaveGestorSegura123!',
          accessType: 'ADMIN',
          invitationToken: op1Token,
        },
      });
      assert.equal(regOp1.statusCode, 200);
      assert.equal(regOp1.json().user.role, 'ADMIN');
      assert.equal(regOp1.json().user.adminLevel, 'OPERATOR');
      const op1Id = regOp1.json().user.id as string;
      const op1Cookie = cookieOf(regOp1);

      // ROOT creates a second operator + a ROOT community invitation
      const invOp2 = await action(rootCookie, 'INVITE_OPERATOR', { username: 'gestor.dos' });
      assert.equal(invOp2.statusCode, 200);
      const rootComInv = await action(rootCookie, 'INVITE_COMMUNITY', {
        username: 'com.invitada.root',
      });
      assert.equal(rootComInv.statusCode, 200);
      const rootComInvId = rootComInv.json().id as string;

      // 3. Register a pending community + pending brigade so OPERATOR can approve / reject
      const comReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Rosa Comunidad',
          username: 'rosa.com',
          password: 'PasswordRosa123!',
          accessType: 'COM',
        },
      });
      const comUserId = comReg.json().user.id as string;
      const comCookie = cookieOf(comReg);
      const comSub = await action(comCookie, 'SUBMIT_COMMUNITY', {
        name: 'Comunidad Villa Sol',
        administrativeArea: area,
        zone: 'Catacaos',
        population: 240,
        position: [-5.266, -80.678],
        reference: 'Plaza central',
        locationConfirmed: true,
      });
      assert.equal(comSub.statusCode, 200);
      const comAdmissionId = comSub.json().id as string;

      const briReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Luis Brigada',
          username: 'luis.bri',
          password: 'PasswordLuis123!',
          accessType: 'BRI',
        },
      });
      const briCookie = cookieOf(briReg);
      const briSub = await action(briCookie, 'SUBMIT_BRIGADE', {
        name: 'Brigada Norte',
        administrativeArea: area,
        zone: 'Catacaos',
        contact: '999888777',
      });
      assert.equal(briSub.statusCode, 200);
      const briAdmissionId = briSub.json().id as string;

      // 4. OPERATOR approves community, rejects brigade, invites an NGO, and revokes their own invitation
      const opApprove = await action(op1Cookie, 'REVIEW_ADMISSION', {
        id: comAdmissionId,
        approve: true,
      });
      assert.equal(opApprove.statusCode, 200);
      const approvedCommuneId = opApprove.json().organizationId as string;

      const opReject = await action(op1Cookie, 'REVIEW_BRIGADE', {
        id: briAdmissionId,
        approve: false,
        reason: 'Falta teléfono de contacto verificado.',
      });
      assert.equal(opReject.statusCode, 200);

      const opInvNgo = await action(op1Cookie, 'INVITE_NGO', { username: 'ong.de.gestor' });
      assert.equal(opInvNgo.statusCode, 200);
      assert.ok(opInvNgo.json().invitationToken);
      const opInvNgoId = opInvNgo.json().id as string;

      // Operator CAN revoke their own pending invitation
      assert.equal(
        (await action(op1Cookie, 'REVOKE_NGO_INVITATION', { id: opInvNgoId })).statusCode,
        200,
      );

      // 5. Strict 403 boundaries for OPERATOR
      assert.equal(
        (await action(op1Cookie, 'REVOKE_INVITATION', { id: rootComInvId })).statusCode,
        403,
      );
      assert.equal(
        (await action(op1Cookie, 'INVITE_OPERATOR', { username: 'gestor.ilegal' })).statusCode,
        403,
      );
      assert.equal(
        (
          await action(op1Cookie, 'SET_ACCOUNT_STATE', {
            id: comUserId,
            version: 1,
            state: 'SUSPENDED',
            reason: 'Intento no autorizado',
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await action(op1Cookie, 'INVITE_REPRESENTATIVE', {
            communeId: approvedCommuneId,
            username: 'nuevo.rep',
            reason: 'Intento no autorizado',
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'GET',
            url: '/api/workspace?screen=%2Fadmin%2Fusuarios',
            headers: { cookie: op1Cookie },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'GET',
            url: '/api/workspace?screen=%2Fadmin%2Factividad',
            headers: { cookie: op1Cookie },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'GET',
            url: '/api/admin/activity?scope=access',
            headers: { cookie: op1Cookie },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'GET',
            url: '/api/diagnostics',
            headers: { cookie: op1Cookie },
          })
        ).statusCode,
        403,
      );

      // 6. Privacy check: OPERATOR workspace NEVER leaks ROOT, other operators, accounts, or adminInvitations
      const opWsRes = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fadmin%2Fcomunidades',
        headers: { cookie: op1Cookie },
      });
      assert.equal(opWsRes.statusCode, 200);
      const opWsText = opWsRes.body;
      assert.ok(!opWsText.includes('root_titular'), 'No debe filtrar el usuario del superadmin');
      assert.ok(!opWsText.includes('Sergio Titular'), 'No debe filtrar el nombre del superadmin');
      assert.ok(!opWsText.includes('gestor.dos'), 'No debe filtrar invitaciones de otros gestores');
      const opWs = opWsRes.json() as {
        accounts?: unknown[];
        adminInvitations?: unknown[];
        invitations?: { id: string; shareToken?: string }[];
      };
      assert.deepEqual(opWs.accounts, []);
      assert.equal(opWs.adminInvitations, undefined);
      const seenRootInvite = opWs.invitations?.find((i) => i.id === rootComInvId);
      assert.equal(
        seenRootInvite?.shareToken,
        undefined,
        'OPERATOR no debe recibir shareToken de invitaciones de ROOT',
      );

      // 7. ROOT Activity feed: access summary counts + per-actor filter + operation scope
      const actRes = await app.inject({
        method: 'GET',
        url: '/api/admin/activity?scope=access',
        headers: { cookie: rootCookie },
      });
      assert.equal(actRes.statusCode, 200);
      const actBody = actRes.json() as {
        total: number;
        items: { actionLabel: string; summary: string }[];
        actorSummaries: {
          id: string;
          adminLevel: string;
          approvals: number;
          rejections: number;
          invitations: number;
        }[];
      };
      const opSummary = actBody.actorSummaries.find((s) => s.id === op1Id);
      assert.ok(opSummary);
      assert.equal(opSummary.adminLevel, 'OPERATOR');
      assert.equal(opSummary.approvals, 1);
      assert.equal(opSummary.rejections, 1);
      assert.equal(opSummary.invitations, 1);
      assert.ok(
        actBody.items.some(
          (i) => i.actionLabel === 'Alta aprobada' && i.summary.includes('Villa Sol'),
        ),
      );
      assert.ok(
        actBody.items.some(
          (i) => i.actionLabel === 'Alta rechazada' && i.summary.includes('Brigada Norte'),
        ),
      );

      const filteredAct = await app.inject({
        method: 'GET',
        url: `/api/admin/activity?scope=access&actorId=${encodeURIComponent(op1Id)}`,
        headers: { cookie: rootCookie },
      });
      assert.equal(filteredAct.statusCode, 200);
      assert.ok(filteredAct.json().items.length >= 4);

      const opScopeAct = await app.inject({
        method: 'GET',
        url: '/api/admin/activity?scope=operation',
        headers: { cookie: rootCookie },
      });
      assert.equal(opScopeAct.statusCode, 200);

      // 8. ROOT suspends OPERATOR -> operator sessions immediately invalidated (401)
      const suspendOp = await action(rootCookie, 'SET_ACCOUNT_STATE', {
        id: op1Id,
        version: 1,
        state: 'SUSPENDED',
        reason: 'Fin de turno operativo',
      });
      assert.equal(suspendOp.statusCode, 200);
      const afterSuspend = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { cookie: op1Cookie },
      });
      assert.equal(afterSuspend.statusCode, 401);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);

test(
  'baja lógica reversible de cuentas y organizaciones, reutilización de nombre activo y exportación PDF/Excel de actividad',
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    const tempDb = 'alivia_soft_' + randomUUID().replaceAll('-', '').slice(0, 16);
    const system = connect(url.href, { max: 2 });
    await system.query('CREATE DATABASE ' + tempDb);
    url.pathname = '/' + tempDb;
    const pool = connect(url.href, { max: 4 });
    await migrate(pool);
    const setupToken = 'setup-soft-' + randomUUID();
    const secret = 'soft-secret-' + randomUUID();
    const app = await buildApp({
      pool,
      origin: 'http://127.0.0.1:4191',
      invitationSecret: secret,
      setupToken,
      adminUsername: 'root_soft',
    });
    const cookieOf = (res: { headers: Record<string, unknown> }) =>
      String(res.headers['set-cookie'] ?? '').split(';')[0];
    const action = (cookie: string, type: string, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie, 'x-request-id': randomUUID() },
        payload: { type, payload },
      });
    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/territory/search?q=catacaos',
    });
    const catacaos = searchRes.json().items[0];
    const area = {
      countryCode: 'PE',
      departmentCode: '20',
      provinceCode: '2001',
      districtCode: '200105',
      catalogVersion: catacaos.catalogVersion,
    };
    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          token: setupToken,
          name: 'Admin Soft',
          password: 'PasswordTitularSuper123!',
        },
      });
      assert.equal(setupRes.statusCode, 200);
      const rootCookie = cookieOf(setupRes);

      // 1. Persona A se registra como ONG única por error y es aprobada
      const regA = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Ana Error',
          username: 'ana.error',
          password: 'ClaveSegura99!',
          accessType: 'ONG',
        },
      });
      assert.equal(regA.statusCode, 200);
      const userAId = regA.json().user.id as string;
      const cookieA = cookieOf(regA);

      const submitNgoA = await action(cookieA, 'SUBMIT_NGO', {
        name: 'ONG Esperanza Piura',
        contact: '999888777',
        administrativeArea: area,
      });
      assert.equal(submitNgoA.statusCode, 200);
      const approveNgoA = await action(rootCookie, 'REVIEW_NGO', {
        id: submitNgoA.json().id,
        approve: true,
      });
      assert.equal(approveNgoA.statusCode, 200);
      const ngoAId = approveNgoA.json().organizationId as string;

      // 2. Sin deactivateOwnedOrganizations, dar de baja a Persona A bloquea con 409
      const blockedDelete = await action(rootCookie, 'SET_ACCOUNT_STATE', {
        id: userAId,
        version: 1,
        state: 'DELETED',
        reason: 'Registro por error',
      });
      assert.equal(blockedDelete.statusCode, 409);

      // 3. Con deactivateOwnedOrganizations: true, desactiva su ONG y da de baja su cuenta atómicamente
      const atomicDelete = await action(rootCookie, 'SET_ACCOUNT_STATE', {
        id: userAId,
        version: 1,
        state: 'DELETED',
        reason: 'Se registró por error',
        deactivateOwnedOrganizations: true,
      });
      assert.equal(atomicDelete.statusCode, 200);

      // Historial y usuario se conservan en BD (cero hard-delete)
      const persistedUserA = await pool.query(
        'SELECT state, username FROM identity.users WHERE id=$1',
        [userAId],
      );
      assert.equal(persistedUserA.rows[0].state, 'DELETED');
      assert.equal(persistedUserA.rows[0].username, 'ana.error');
      const persistedNgoA = await pool.query(
        'SELECT active, version FROM org.organizations WHERE id=$1',
        [ngoAId],
      );
      assert.equal(persistedNgoA.rows[0].active, false);

      // 4. Registrar otra cuenta con el mismo @username mientras está DELETED informa claramente reactivación
      const dupUsername = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Otra Ana',
          username: 'ana.error',
          password: 'ClaveSegura99!',
          accessType: 'ONG',
        },
      });
      assert.equal(dupUsername.statusCode, 409);
      assert.match(dupUsername.json().error, /dada de baja/i);

      // 5. No se puede pasar DELETED -> SUSPENDED, pero SÍ reactivar DELETED -> ACTIVE
      const invalidSuspend = await action(rootCookie, 'SET_ACCOUNT_STATE', {
        id: userAId,
        version: 2,
        state: 'SUSPENDED',
        reason: 'Intento inválido',
      });
      assert.equal(invalidSuspend.statusCode, 409);

      const reactivateA = await action(rootCookie, 'SET_ACCOUNT_STATE', {
        id: userAId,
        version: 2,
        state: 'ACTIVE',
        reason: 'Se confirmó que la persona sí operará',
      });
      assert.equal(reactivateA.statusCode, 200);

      const loginAgainA = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'ana.error', password: 'ClaveSegura99!' },
      });
      assert.equal(loginAgainA.statusCode, 200);

      // Login universal: /api/login solo acepta usuario + contraseña y /acceso-admin ya no existe
      const loginExtraField = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'ana.error', password: 'ClaveSegura99!', accessType: 'ADMIN' },
      });
      assert.equal(loginExtraField.statusCode, 422);
      const loginWrongPw = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'ana.error', password: 'otra-clave-erronea' },
      });
      assert.equal(loginWrongPw.statusCode, 401);
      const retiredAdminLogin = await app.inject({
        method: 'GET',
        url: '/acceso-admin',
      });
      assert.equal(retiredAdminLogin.statusCode, 404);

      // 6. Persona B puede registrar una ONG activa con el MISMO nombre en el MISMO distrito (índice parcial 0009)
      const regB = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Bruno Real',
          username: 'bruno.real',
          password: 'ClaveSegura99!',
          accessType: 'ONG',
        },
      });
      assert.equal(regB.statusCode, 200);
      const cookieB = cookieOf(regB);
      const submitNgoB = await action(cookieB, 'SUBMIT_NGO', {
        name: 'ONG Esperanza Piura',
        contact: '988777666',
        administrativeArea: area,
      });
      assert.equal(submitNgoB.statusCode, 200);
      const approveNgoB = await action(rootCookie, 'REVIEW_NGO', {
        id: submitNgoB.json().id,
        approve: true,
      });
      assert.equal(approveNgoB.statusCode, 200);
      const ngoBId = approveNgoB.json().organizationId as string;
      assert.notEqual(ngoBId, ngoAId);

      // Reactivar ONG A mientras ONG B está activa con el mismo nombre y distrito -> 409 claro
      const conflictEnableA = await action(rootCookie, 'SET_NGO_ACTIVE', {
        id: ngoAId,
        version: persistedNgoA.rows[0].version,
        active: true,
        reason: 'Intento de choque de nombre',
      });
      assert.equal(conflictEnableA.statusCode, 409);
      assert.match(conflictEnableA.json().error, /mismo distrito/i);

      // Desactivar ONG B y ahora sí habilitar ONG A -> 200
      const disableNgoB = await action(rootCookie, 'SET_NGO_ACTIVE', {
        id: ngoBId,
        version: 1,
        active: false,
        reason: 'Cierre temporal ONG B',
      });
      assert.equal(disableNgoB.statusCode, 200);
      const enableNgoA = await action(rootCookie, 'SET_NGO_ACTIVE', {
        id: ngoAId,
        version: persistedNgoA.rows[0].version,
        active: true,
        reason: 'Rehabilitación ONG A',
      });
      assert.equal(enableNgoA.statusCode, 200);

      // 7. Exportación de Actividad a Excel (.xlsx) y PDF (.pdf) solo para ROOT
      const forbiddenExport = await app.inject({
        method: 'GET',
        url: '/api/admin/activity/export?format=pdf&scope=access',
        headers: { cookie: cookieB },
      });
      assert.equal(forbiddenExport.statusCode, 403);

      const xlsxRes = await app.inject({
        method: 'GET',
        url: '/api/admin/activity/export?format=xlsx&scope=access',
        headers: { cookie: rootCookie },
      });
      assert.equal(xlsxRes.statusCode, 200);
      assert.match(String(xlsxRes.headers['content-type']), /spreadsheetml\.sheet/);
      assert.match(
        String(xlsxRes.headers['content-disposition']),
        /alivia-actividad-accesos-.*\.xlsx/,
      );
      assert.equal(xlsxRes.rawPayload.subarray(0, 2).toString('utf8'), 'PK');
      const { default: ExcelJS } = await import('exceljs');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsxRes.rawPayload as unknown as ArrayBuffer);
      assert.ok(wb.getWorksheet('Gestión de accesos'));
      assert.ok(wb.getWorksheet('Resumen por cuenta'));

      const pdfRes = await app.inject({
        method: 'GET',
        url: '/api/admin/activity/export?format=pdf&scope=access',
        headers: { cookie: rootCookie },
      });
      assert.equal(pdfRes.statusCode, 200);
      assert.match(String(pdfRes.headers['content-type']), /application\/pdf/);
      assert.match(
        String(pdfRes.headers['content-disposition']),
        /alivia-actividad-accesos-.*\.pdf/,
      );
      assert.equal(pdfRes.rawPayload.subarray(0, 5).toString('utf8'), '%PDF-');

      const opXlsxRes = await app.inject({
        method: 'GET',
        url: '/api/admin/activity/export?format=xlsx&scope=operation&category=solicitudes',
        headers: { cookie: rootCookie },
      });
      assert.equal(opXlsxRes.statusCode, 200);
      assert.equal(opXlsxRes.rawPayload.subarray(0, 2).toString('utf8'), 'PK');

      // 8. Liveness sin BD, caché pública con ETag/304 y cortocircuito 304 en /api/workspace
      const liveRes = await app.inject({ method: 'GET', url: '/api/live' });
      assert.equal(liveRes.statusCode, 200);
      assert.deepEqual(liveRes.json(), { ok: true });

      const pub1 = await app.inject({ method: 'GET', url: '/api/public/summary' });
      assert.equal(pub1.statusCode, 200);
      assert.match(String(pub1.headers['cache-control']), /public, max-age=15/);
      assert.ok(pub1.headers.etag);
      const pub304 = await app.inject({
        method: 'GET',
        url: '/api/public/summary',
        headers: { 'if-none-match': String(pub1.headers.etag) },
      });
      assert.equal(pub304.statusCode, 304);

      const ws1 = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fadmin%2Fusuarios',
        headers: { cookie: rootCookie },
      });
      assert.equal(ws1.statusCode, 200);
      assert.ok(ws1.headers.etag);
      const ws304 = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fadmin%2Fusuarios',
        headers: { cookie: rootCookie, 'if-none-match': String(ws1.headers.etag) },
      });
      assert.equal(ws304.statusCode, 304);

      // Tras una mutación, tanto /api/workspace como /api/public/summary invalidan el ETag anterior
      const toggleAfter = await action(rootCookie, 'SET_NGO_ACTIVE', {
        id: ngoAId,
        version: persistedNgoA.rows[0].version + 1,
        active: false,
        reason: 'Prueba invalidación de caché',
      });
      assert.equal(toggleAfter.statusCode, 200);

      const wsAfter = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fadmin%2Fusuarios',
        headers: { cookie: rootCookie, 'if-none-match': String(ws1.headers.etag) },
      });
      assert.equal(wsAfter.statusCode, 200);
      assert.notEqual(wsAfter.headers.etag, ws1.headers.etag);

      const pubAfter = await app.inject({
        method: 'GET',
        url: '/api/public/summary',
        headers: { 'if-none-match': String(pub1.headers.etag) },
      });
      assert.equal(pubAfter.statusCode, 200);
      assert.notEqual(pubAfter.headers.etag, pub1.headers.etag);

      // 9. Cambio de contraseña web (/api/account/password) + rotación de sesión + auditoría + /admin/perfil y /cuenta/perfil
      const unauthPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        payload: { currentPassword: 'x', newPassword: 'OtraClaveValida123!' },
      });
      assert.equal(unauthPw.statusCode, 401);

      const adminSecondLogin = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'root_soft', password: 'PasswordTitularSuper123!' },
      });
      assert.equal(adminSecondLogin.statusCode, 200);
      const rootSecondCookie =
        adminSecondLogin.headers['set-cookie']?.toString().split(';')[0] ?? '';
      assert.ok(rootSecondCookie && rootSecondCookie !== rootCookie);

      const wrongCurrent = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: rootCookie },
        payload: { currentPassword: 'ClaveIncorrecta999!', newPassword: 'NuevaClaveRootSegura99!' },
      });
      assert.equal(wrongCurrent.statusCode, 422);
      assert.ok(wrongCurrent.json().fields?.currentPassword);

      const samePassword = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: rootCookie },
        payload: {
          currentPassword: 'PasswordTitularSuper123!',
          newPassword: 'PasswordTitularSuper123!',
        },
      });
      assert.equal(samePassword.statusCode, 422);
      assert.ok(samePassword.json().fields?.newPassword);

      const shortAdminPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: rootCookie },
        payload: { currentPassword: 'PasswordTitularSuper123!', newPassword: 'Corta123!' },
      });
      assert.equal(shortAdminPw.statusCode, 422);
      assert.match(String(shortAdminPw.json().fields?.newPassword), /12 caracteres/);

      const weakAdminPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: rootCookie },
        payload: { currentPassword: 'PasswordTitularSuper123!', newPassword: 'aaaaaaaaaaaa' },
      });
      assert.equal(weakAdminPw.statusCode, 422);
      assert.ok(weakAdminPw.json().fields?.newPassword);

      const changedAdmin = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: rootCookie },
        payload: {
          currentPassword: 'PasswordTitularSuper123!',
          newPassword: 'NuevaClaveRootSegura2026!',
        },
      });
      assert.equal(changedAdmin.statusCode, 200);
      assert.equal(changedAdmin.json().ok, true);
      assert.equal(changedAdmin.json().revokedOtherSessions, 1);
      const rotatedRootCookie = changedAdmin.headers['set-cookie']?.toString().split(';')[0] ?? '';
      assert.ok(rotatedRootCookie && rotatedRootCookie !== rootCookie);

      const oldCookieCheck = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { cookie: rootCookie },
      });
      assert.equal(oldCookieCheck.statusCode, 401);

      const secondCookieCheck = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { cookie: rootSecondCookie },
      });
      assert.equal(secondCookieCheck.statusCode, 401);

      const adminProfileScreen = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fadmin%2Fperfil',
        headers: { cookie: rotatedRootCookie },
      });
      assert.equal(adminProfileScreen.statusCode, 200);
      assert.equal(adminProfileScreen.json().workspace.screen, '/admin/perfil');

      const oldPassLogin = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'root_soft', password: 'PasswordTitularSuper123!' },
      });
      assert.equal(oldPassLogin.statusCode, 401);

      const newPassLogin = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'root_soft', password: 'NuevaClaveRootSegura2026!' },
      });
      assert.equal(newPassLogin.statusCode, 200);

      const activityAfterPw = await app.inject({
        method: 'GET',
        url: '/api/admin/activity?scope=access',
        headers: { cookie: rotatedRootCookie },
      });
      assert.equal(activityAfterPw.statusCode, 200);
      const pwAuditItem = (
        activityAfterPw.json().items as Array<{
          actionLabel: string;
          detail?: string;
        }>
      ).find((item) => item.actionLabel === 'Contraseña actualizada');
      assert.ok(pwAuditItem, 'La actividad debe registrar el cambio de contraseña');
      assert.match(String(pwAuditItem?.detail), /1 otra sesión activa/);

      const pendingReg = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Cuenta Perfil Pendiente',
          username: 'perfil_pendiente_1',
          password: 'ClaveInicial123',
          accessType: 'COM',
        },
      });
      assert.equal(pendingReg.statusCode, 200);
      const pendingCookie = pendingReg.headers['set-cookie']?.toString().split(';')[0] ?? '';

      const pendingProfileWs = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fcuenta%2Fperfil',
        headers: { cookie: pendingCookie },
      });
      assert.equal(pendingProfileWs.statusCode, 200);
      assert.equal(pendingProfileWs.json().workspace.screen, '/cuenta/perfil');

      const usernameMatchPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: pendingCookie },
        payload: { currentPassword: 'ClaveInicial123', newPassword: 'PERFIL_PENDIENTE_1' },
      });
      assert.equal(usernameMatchPw.statusCode, 422);
      assert.match(String(usernameMatchPw.json().fields?.newPassword), /usuario/i);

      const pendingAliasRes = await app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie: pendingCookie, 'x-request-id': randomUUID() },
        payload: {
          type: 'ADD_LOGIN_ACCESS',
          payload: { accessType: 'ONG', username: 'alias_perfil_ong' },
        },
      });
      assert.equal(pendingAliasRes.statusCode, 200);

      const aliasMatchPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: pendingCookie },
        payload: { currentPassword: 'ClaveInicial123', newPassword: 'alias_perfil_ong' },
      });
      assert.equal(aliasMatchPw.statusCode, 422);

      const memberShortPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: pendingCookie },
        payload: { currentPassword: 'ClaveInicial123', newPassword: 'Corta12' },
      });
      assert.equal(memberShortPw.statusCode, 422);

      const memberOkPw = await app.inject({
        method: 'POST',
        url: '/api/account/password',
        headers: { cookie: pendingCookie },
        payload: { currentPassword: 'ClaveInicial123', newPassword: 'ClaveNueva8' },
      });
      assert.equal(memberOkPw.statusCode, 200);
      assert.equal(memberOkPw.json().revokedOtherSessions, 0);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);

test(
  'cobertura nacional Perú (25 departamentos, polígonos distritales, filtros regionales ONG/Brigada y transparencia)',
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    const tempDb = 'alivia_peru_' + randomUUID().replaceAll('-', '').slice(0, 16);
    const system = connect(url.href, { max: 2 });
    await system.query('CREATE DATABASE ' + tempDb);
    url.pathname = '/' + tempDb;
    const pool = connect(url.href, { max: 4 });
    await migrate(pool);
    const setupToken = 'setup-peru-' + randomUUID();
    const secret = 'peru-secret-' + randomUUID();
    const app = await buildApp({
      pool,
      origin: 'http://127.0.0.1:4191',
      invitationSecret: secret,
      setupToken,
      adminUsername: 'root_peru',
    });
    const cookieOf = (res: { headers: Record<string, unknown> }) =>
      String(res.headers['set-cookie'] ?? '').split(';')[0];
    const action = (cookie: string, type: string, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie, 'x-request-id': randomUUID() },
        payload: { type, payload },
      });
    try {
      // 1. Verificar 25 departamentos y muestra de polígonos de Costa, Sierra y Selva (con LRU cache)
      const deptsRes = await app.inject({ method: 'GET', url: '/api/territory/departments' });
      assert.equal(deptsRes.statusCode, 200);
      assert.equal(deptsRes.json().items.length, 25);
      const catalogVersion = deptsRes.json().metadata.version as string;

      for (const sampleCode of [
        '010101',
        '040101',
        '070101',
        '080101',
        '150101',
        '160101',
        '170101',
        '200101',
        '210101',
        '230101',
        '250101',
      ]) {
        const geomRes = await app.inject({
          method: 'GET',
          url: `/api/territory/district/${sampleCode}`,
        });
        assert.equal(geomRes.statusCode, 200, `Geometría faltante para ${sampleCode}`);
        assert.equal(geomRes.json().features.length, 1);
      }

      const searchCusco = await app.inject({
        method: 'GET',
        url: '/api/territory/search?q=cusco&department=08',
      });
      assert.equal(searchCusco.statusCode, 200);
      assert.ok(
        searchCusco
          .json()
          .items.some((item: { districtCode: string }) => item.districtCode === '080101'),
      );

      // 2. Superadmin + Comunidad en Cusco (08) + ONG en Lima (15)
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { token: setupToken, name: 'Admin Nacional', password: 'PasswordNacional2026!' },
      });
      assert.equal(setupRes.statusCode, 200);
      const rootCookie = cookieOf(setupRes);

      const regCusco = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Líder Cusco',
          username: 'com_cusco_nac',
          password: 'PasswordCusco123',
          accessType: 'COM',
        },
      });
      const cuscoCookie = cookieOf(regCusco);
      const admCusco = await action(cuscoCookie, 'SUBMIT_COMMUNITY', {
        name: 'Comunidad Valle Sagrado',
        administrativeArea: {
          countryCode: 'PE',
          departmentCode: '08',
          provinceCode: '0801',
          districtCode: '080101',
          catalogVersion,
        },
        position: [-13.5167, -71.9788],
        reference: 'Plaza de Armas Cusco',
        locationConfirmed: true,
        population: 320,
      });
      assert.equal(admCusco.statusCode, 200);
      const revCusco = await action(rootCookie, 'REVIEW_ADMISSION', {
        id: admCusco.json().id,
        approve: true,
      });
      assert.equal(revCusco.statusCode, 200);

      const createReqCusco = await action(cuscoCookie, 'CREATE_REQUEST', {
        lines: [{ productId: 'frazada', quantity: 40 }],
        population: 320,
        situation: 'Helada severa en comunidad altoandina',
        justification: 'Abrigo urgente',
        destinationVersion: 1,
        destinationConfirmed: true,
      });
      assert.equal(createReqCusco.statusCode, 200);

      const regNgoLima = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'ONG Lima',
          username: 'ong_lima_nac',
          password: 'PasswordLima123',
          accessType: 'ONG',
        },
      });
      const ngoLimaCookie = cookieOf(regNgoLima);
      const admNgo = await action(ngoLimaCookie, 'SUBMIT_NGO', {
        name: 'Solidaridad Lima',
        administrativeArea: {
          countryCode: 'PE',
          departmentCode: '15',
          provinceCode: '1501',
          districtCode: '150122',
          catalogVersion,
        },
        contact: 'contacto@solidaridadlima.pe',
      });
      assert.equal(admNgo.statusCode, 200);
      assert.equal(
        (await action(rootCookie, 'REVIEW_NGO', { id: admNgo.json().id, approve: true }))
          .statusCode,
        200,
      );

      // ONG de Lima puede registrar un almacén operativo en Cusco (cobertura nacional de almacenes)
      const crossDeptWarehouse = await action(ngoLimaCookie, 'SAVE_WAREHOUSE', {
        name: 'Almacén Regional Cusco',
        position: [-13.5167, -71.9788],
        reference: 'Av. El Sol Cusco',
        locationConfirmed: true,
      });
      assert.equal(crossDeptWarehouse.statusCode, 200);

      // Comunidad en Cusco con pin en otro distrito del mismo departamento marca pointWithinReference = false para revisión admin
      const regDrift = await app.inject({
        method: 'POST',
        url: '/api/register',
        payload: {
          name: 'Líder Desviado',
          username: 'com_cusco_drift',
          password: 'PasswordCusco123',
          accessType: 'COM',
        },
      });
      const driftCookie = cookieOf(regDrift);
      const driftAdm = await action(driftCookie, 'SUBMIT_COMMUNITY', {
        name: 'Comunidad San Jerónimo declarada en Cusco',
        administrativeArea: {
          countryCode: 'PE',
          departmentCode: '08',
          provinceCode: '0801',
          districtCode: '080101',
          catalogVersion,
        },
        position: [-13.545, -71.885],
        reference: 'San Jerónimo, Cusco',
        locationConfirmed: true,
      });
      assert.equal(driftAdm.statusCode, 200);
      const adminWs = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fadmin%2Fcomunidades',
        headers: { cookie: rootCookie },
      });
      const pendingDrift = adminWs
        .json()
        .admissions.find((a: { id: string }) => a.id === driftAdm.json().id);
      assert.equal(pendingDrift?.profile?.administrativeArea?.pointWithinReference, false);

      // 0015 persiste point_within_reference en PostgreSQL (sin recalcular polígonos en cada lectura)
      const persistedFlags = await pool.query<{ point_within_reference: boolean | null }>(
        'SELECT point_within_reference FROM org.admissions WHERE id IN ($1, $2) ORDER BY created_at',
        [admCusco.json().id, driftAdm.json().id],
      );
      assert.deepEqual(
        persistedFlags.rows.map((r) => r.point_within_reference),
        [true, false],
      );

      // 3. ONG de Lima en /ong/solicitudes y /ong/dashboard?map=1: push-down SQL filtra Lima (0 locales, 1 nacional), ?department=all muestra Cusco
      const wsDefault = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fong%2Fsolicitudes',
        headers: { cookie: ngoLimaCookie },
      });
      assert.equal(wsDefault.statusCode, 200);
      assert.equal(wsDefault.json().requests.length, 0);
      assert.deepEqual(wsDefault.json().workspace.regionSummary, {
        ownDepartmentCode: '15',
        ownDepartmentName: 'LIMA',
        activeDepartment: '15',
        localCount: 0,
        nationalCount: 1,
      });

      const wsNational = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fong%2Fsolicitudes%3Fdepartment%3Dall',
        headers: { cookie: ngoLimaCookie },
      });
      assert.equal(wsNational.statusCode, 200);
      assert.equal(wsNational.json().requests.length, 1);
      assert.equal(wsNational.json().workspace.regionSummary.activeDepartment, 'all');

      // Mapa operativo /ong/dashboard?map=1 respeta push-down departamental y botón Todo el Perú
      const wsMapLocal = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fong%2Fdashboard%3Fmap%3D1',
        headers: { cookie: ngoLimaCookie },
      });
      assert.equal(wsMapLocal.statusCode, 200);
      assert.equal(wsMapLocal.json().requests.length, 0);
      assert.equal(wsMapLocal.json().workspace.regionSummary.nationalCount, 1);

      const wsMapAll = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fong%2Fdashboard%3Fmap%3D1%26department%3Dall',
        headers: { cookie: ngoLimaCookie },
      });
      assert.equal(wsMapAll.statusCode, 200);
      assert.equal(wsMapAll.json().requests.length, 1);

      // Detalle individual y pantallas de inventario funcionan con push-down SQL
      const singleReqId = wsNational.json().requests[0].id as string;
      const wsSingleReq = await app.inject({
        method: 'GET',
        url: `/api/workspace?screen=${encodeURIComponent(`/ong/solicitudes/${singleReqId}`)}`,
        headers: { cookie: ngoLimaCookie },
      });
      assert.equal(wsSingleReq.statusCode, 200);
      assert.equal(wsSingleReq.json().requests.length, 1);
      assert.equal(wsSingleReq.json().requests[0].id, singleReqId);

      const wsInventory = await app.inject({
        method: 'GET',
        url: '/api/workspace?screen=%2Fong%2Finventario',
        headers: { cookie: ngoLimaCookie },
      });
      assert.equal(wsInventory.statusCode, 200);
      assert.equal(wsInventory.json().requests.length, 0);
      assert.equal(wsInventory.json().warehouses.length, 1);

      // 4. Transparencia pública pre-filtrada por departamento (?department=08 vs ?department=20)
      const pubCuscoCases = await app.inject({
        method: 'GET',
        url: '/api/public/cases?department=08',
      });
      assert.equal(pubCuscoCases.statusCode, 200);
      assert.equal(pubCuscoCases.json().items.length, 1);
      assert.equal(pubCuscoCases.json().items[0].departmentName, 'CUSCO');
      assert.equal(pubCuscoCases.json().facets.countsByStage.all, 1);

      const pubPiuraCases = await app.inject({
        method: 'GET',
        url: '/api/public/cases?department=20',
      });
      assert.equal(pubPiuraCases.statusCode, 200);
      assert.equal(pubPiuraCases.json().items.length, 0);
      assert.equal(pubPiuraCases.json().facets.countsByStage.all, 0);

      const pubCuscoTx = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?department=08',
      });
      assert.equal(pubCuscoTx.statusCode, 200);
      assert.equal(pubCuscoTx.json().items.length, 1);
      assert.equal(pubCuscoTx.json().items[0].departmentName, 'CUSCO');
      assert.equal(pubCuscoTx.json().facets.countsByCategory.all, 1);

      const pubPiuraTx = await app.inject({
        method: 'GET',
        url: '/api/public/transactions?department=20',
      });
      assert.equal(pubPiuraTx.statusCode, 200);
      assert.equal(pubPiuraTx.json().items.length, 0);
      assert.equal(pubPiuraTx.json().facets.countsByCategory.all, 0);
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);

test(
  'notificaciones in-app: ciclo completo multi-rol, preferencias territoriales, lectura e idempotencia',
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    const tempDb = 'alivia_notif_' + randomUUID().replaceAll('-', '').slice(0, 16);
    const system = connect(url.href, { max: 2 });
    await system.query('CREATE DATABASE ' + tempDb);
    url.pathname = '/' + tempDb;
    const pool = connect(url.href, { max: 4 });
    await migrate(pool);
    const setupToken = 'setup-notif-' + randomUUID();
    const secret = 'notif-secret-' + randomUUID();
    const app = await buildApp({
      pool,
      origin: 'http://127.0.0.1:4191',
      invitationSecret: secret,
      setupToken,
      adminUsername: 'root_notif',
    });
    const cookieOf = (res: { headers: Record<string, unknown> }) =>
      String(res.headers['set-cookie'] ?? '').split(';')[0];
    const action = (
      cookie: string,
      type: string,
      payload: Record<string, unknown>,
      reqId = randomUUID(),
    ) =>
      app.inject({
        method: 'POST',
        url: '/api/action',
        headers: { cookie, 'x-request-id': reqId },
        payload: { type, payload },
      });
    const listNotifs = async (cookie: string) => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/notifications?limit=25',
        headers: { cookie },
      });
      assert.equal(res.statusCode, 200);
      return res.json() as {
        unreadCount: number;
        items: {
          id: string;
          category: string;
          tone: string;
          title: string;
          body: string;
          href: string;
          readAt: string | null;
        }[];
      };
    };
    const summaryNotifs = async (cookie: string) => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/notifications/summary',
        headers: { cookie },
      });
      assert.equal(res.statusCode, 200);
      return res.json() as {
        unreadCount: number;
        latestId: string | null;
        latestAt: string | null;
      };
    };
    try {
      const deptsRes = await app.inject({ method: 'GET', url: '/api/territory/departments' });
      const catalogVersion = deptsRes.json().metadata.version as string;
      const piuraArea = {
        countryCode: 'PE',
        departmentCode: '20',
        provinceCode: '2001',
        districtCode: '200101',
        catalogVersion,
      };
      const cuscoArea = {
        countryCode: 'PE',
        departmentCode: '08',
        provinceCode: '0801',
        districtCode: '080101',
        catalogVersion,
      };

      // 1. Admin setup
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { token: setupToken, name: 'Admin Notif', password: 'PasswordNotifAdmin2026!' },
      });
      assert.equal(setupRes.statusCode, 200);
      const adminCookie = cookieOf(setupRes);

      // 2. Register COM Piura, ONG Piura, ONG Cusco, BRI Piura, BRI 2 Piura, and rejected COM
      const register = async (
        name: string,
        username: string,
        accessType: 'COM' | 'ONG' | 'BRI',
      ) => {
        const res = await app.inject({
          method: 'POST',
          url: '/api/register',
          payload: { name, username, password: 'PasswordNotif123!', accessType },
        });
        assert.equal(res.statusCode, 200);
        return cookieOf(res);
      };
      const comCookie = await register('Líder Piura', 'com_piura_n', 'COM');
      const rejectedComCookie = await register('Líder Observada', 'com_obs_n', 'COM');
      const ongPiuraCookie = await register('ONG Piura', 'ong_piura_n', 'ONG');
      const ongCuscoCookie = await register('ONG Cusco', 'ong_cusco_n', 'ONG');
      const bri1Cookie = await register('Brigada 1', 'bri1_piura_n', 'BRI');
      const bri2Cookie = await register('Brigada 2', 'bri2_piura_n', 'BRI');

      const admCom = await action(comCookie, 'SUBMIT_COMMUNITY', {
        name: 'Avifap Piura',
        administrativeArea: piuraArea,
        position: [-5.1945, -80.6328],
        reference: 'Plaza de Armas Piura',
        locationConfirmed: true,
        population: 180,
      });
      assert.equal(admCom.statusCode, 200);
      const admRejected = await action(rejectedComCookie, 'SUBMIT_COMMUNITY', {
        name: 'Comunidad Incompleta',
        administrativeArea: piuraArea,
        position: [-5.1945, -80.6328],
        reference: 'Piura',
        locationConfirmed: true,
      });
      assert.equal(admRejected.statusCode, 200);

      const admOngPiura = await action(ongPiuraCookie, 'SUBMIT_NGO', {
        name: 'Abbacol Perú',
        administrativeArea: piuraArea,
        contact: '999000111',
      });
      const admOngCusco = await action(ongCuscoCookie, 'SUBMIT_NGO', {
        name: 'Andes Solidarios Cusco',
        administrativeArea: cuscoArea,
        contact: '999000222',
      });
      const admBri1 = await action(bri1Cookie, 'SUBMIT_BRIGADE', {
        name: 'Brigada Norte 1',
        administrativeArea: piuraArea,
        zone: 'Piura',
        contact: '999000333',
      });
      const admBri2 = await action(bri2Cookie, 'SUBMIT_BRIGADE', {
        name: 'Brigada Norte 2',
        administrativeArea: piuraArea,
        zone: 'Castilla',
        contact: '999000444',
      });

      // Admin received pending admission notifications
      const adminNotifs = await listNotifs(adminCookie);
      assert.equal(adminNotifs.unreadCount, 6);
      assert.ok(
        adminNotifs.items.some(
          (n) => n.category === 'admissions' && n.body.includes('Avifap Piura'),
        ),
      );

      // Admin approves active orgs and observes rejected community
      assert.equal(
        (await action(adminCookie, 'REVIEW_ADMISSION', { id: admCom.json().id, approve: true }))
          .statusCode,
        200,
      );
      assert.equal(
        (
          await action(adminCookie, 'REVIEW_ADMISSION', {
            id: admRejected.json().id,
            approve: false,
            reason: 'Falta precisar dirección.',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (await action(adminCookie, 'REVIEW_NGO', { id: admOngPiura.json().id, approve: true }))
          .statusCode,
        200,
      );
      assert.equal(
        (await action(adminCookie, 'REVIEW_NGO', { id: admOngCusco.json().id, approve: true }))
          .statusCode,
        200,
      );
      const revBri1 = await action(adminCookie, 'REVIEW_BRIGADE', {
        id: admBri1.json().id,
        approve: true,
      });
      const revBri2 = await action(adminCookie, 'REVIEW_BRIGADE', {
        id: admBri2.json().id,
        approve: true,
      });
      assert.equal(revBri1.statusCode, 200);
      assert.equal(revBri2.statusCode, 200);
      const bri2OrgId = revBri2.json().organizationId as string;

      // Applicants got approval/observation notifications
      const comAfterApproval = await listNotifs(comCookie);
      assert.ok(
        comAfterApproval.items.some((n) => n.category === 'accountUpdates' && n.tone === 'success'),
      );
      const obsNotifs = await listNotifs(rejectedComCookie);
      assert.ok(
        obsNotifs.items.some((n) => n.category === 'accountUpdates' && n.tone === 'warning'),
      );

      // Mark single notification read + mark-all read for admin
      const firstAdminNotifId = adminNotifs.items[0].id;
      const readOne = await app.inject({
        method: 'POST',
        url: `/api/notifications/${firstAdminNotifId}/read`,
        headers: { cookie: adminCookie },
      });
      assert.equal(readOne.statusCode, 200);
      assert.equal(readOne.json().unreadCount, 5);
      const readAll = await app.inject({
        method: 'POST',
        url: '/api/notifications/read-all',
        headers: { cookie: adminCookie },
      });
      assert.equal(readAll.statusCode, 200);
      assert.equal(readAll.json().unreadCount, 0);
      assert.equal((await summaryNotifs(adminCookie)).unreadCount, 0);

      // 3. Preferences GET, validation errors (422), and regional scoping for CREATE_REQUEST
      const ongCuscoPrefsRes = await app.inject({
        method: 'GET',
        url: '/api/account/notification-preferences',
        headers: { cookie: ongCuscoCookie },
      });
      assert.equal(ongCuscoPrefsRes.statusCode, 200);
      assert.equal(ongCuscoPrefsRes.json().ownDepartmentCode, '08');
      assert.equal(ongCuscoPrefsRes.json().mailChannelAvailable, false);
      assert.equal(ongCuscoPrefsRes.json().emailEnabled, false);

      const badEmail = await app.inject({
        method: 'POST',
        url: '/api/account/notification-preferences',
        headers: { cookie: ongCuscoCookie },
        payload: {
          categories: {},
          departments: [],
          emailEnabled: false,
          emailAddress: 'no-es-correo',
          emailMode: 'smart',
        },
      });
      assert.equal(badEmail.statusCode, 422);

      const missingEmail = await app.inject({
        method: 'POST',
        url: '/api/account/notification-preferences',
        headers: { cookie: ongCuscoCookie },
        payload: {
          categories: {},
          departments: [],
          emailEnabled: true,
          emailAddress: null,
          emailMode: 'smart',
        },
      });
      assert.equal(missingEmail.statusCode, 422);

      // Request #1 in Piura (idempotent retry must NOT duplicate)
      const reqIdempotencyKey = randomUUID();
      const reqPayload = {
        lines: [{ productId: 'agua', quantity: 20 }],
        population: 180,
        situation: 'Corte de agua tras lluvias',
        justification: 'Abastecimiento urgente',
        destinationVersion: 1,
        destinationConfirmed: true,
      };
      const req1 = await action(comCookie, 'CREATE_REQUEST', reqPayload, reqIdempotencyKey);
      assert.equal(req1.statusCode, 200);
      const req1Id = req1.json().id as string;
      const req1Retry = await action(comCookie, 'CREATE_REQUEST', reqPayload, reqIdempotencyKey);
      assert.equal(req1Retry.statusCode, 200);

      // ONG Piura receives 1 newRequests notification; ONG Cusco receives 0 (different department)
      const ongPiuraNotifs = await listNotifs(ongPiuraCookie);
      assert.equal(ongPiuraNotifs.items.filter((n) => n.category === 'newRequests').length, 1);
      const ongCuscoBefore = await listNotifs(ongCuscoCookie);
      assert.equal(ongCuscoBefore.items.filter((n) => n.category === 'newRequests').length, 0);

      // ONG Cusco switches preference to ALL Peru -> receives notification for Request #2 in Piura
      const saveAllPeru = await app.inject({
        method: 'POST',
        url: '/api/account/notification-preferences',
        headers: { cookie: ongCuscoCookie },
        payload: {
          categories: { newRequests: true },
          departments: ['ALL'],
          emailEnabled: false,
          emailAddress: null,
          emailMode: 'smart',
        },
      });
      assert.equal(saveAllPeru.statusCode, 200);
      assert.deepEqual(saveAllPeru.json().preferences.departments, ['ALL']);

      const req2 = await action(comCookie, 'CREATE_REQUEST', {
        lines: [{ productId: 'frazada', quantity: 10 }],
        population: 180,
        situation: 'Lluvias nocturnas',
        justification: 'Abrigo para familias',
        destinationVersion: 1,
        destinationConfirmed: true,
      });
      assert.equal(req2.statusCode, 200);
      const req2Id = req2.json().id as string;

      const ongCuscoAfter = await listNotifs(ongCuscoCookie);
      assert.equal(ongCuscoAfter.items.filter((n) => n.category === 'newRequests').length, 1);

      // 4. Full logistics notification cycle on req1 (commit -> prepare -> claim -> withdraw -> incident -> resume -> handoff -> return -> accept return -> arrive -> receive partial/diff -> authorize replacement)
      const whRes = await action(ongPiuraCookie, 'SAVE_WAREHOUSE', {
        name: 'Almacén Piura Centro',
        position: [-5.192, -80.629],
        reference: 'Av. Grau Piura',
        locationConfirmed: true,
      });
      assert.equal(whRes.statusCode, 200);
      const whId = whRes.json().id as string;

      assert.equal(
        (
          await action(ongPiuraCookie, 'ADD_STOCK_BATCH', {
            warehouseId: whId,
            items: [
              { productId: 'agua', quantity: 100, expiry: '2028-12-31' },
              { productId: 'frazada', quantity: 50, expiry: null },
            ],
          })
        ).statusCode,
        200,
      );

      const commit1 = await action(ongPiuraCookie, 'COMMIT_SUPPORT', {
        id: req1Id,
        version: 1,
        warehouseId: whId,
        lines: [{ productId: 'agua', quantity: 20 }],
      });
      assert.equal(commit1.statusCode, 200);
      const assignment1Id = commit1.json().id as string;

      const prep1 = await action(ongPiuraCookie, 'PREPARE_DELIVERY', {
        id: assignment1Id,
        version: 1,
        confirmed: true,
      });
      assert.equal(prep1.statusCode, 200);

      // Community notified of commit & prepare; Brigade 1 notified of available pickup
      const comAfterPrep = await listNotifs(comCookie);
      assert.ok(comAfterPrep.items.some((n) => n.title.includes('Apoyo comprometido')));
      assert.ok(comAfterPrep.items.some((n) => n.title.includes('Ayuda lista para recojo')));
      const bri1AfterPrep = await listNotifs(bri1Cookie);
      assert.ok(bri1AfterPrep.items.some((n) => n.category === 'availablePickups'));

      const claim1 = await action(bri1Cookie, 'CLAIM_DELIVERY', {
        id: assignment1Id,
        version: 2,
        capacityConfirmed: true,
      });
      assert.equal(claim1.statusCode, 200);
      const dispatch1Id = claim1.json().id as string;

      assert.equal(
        (
          await action(bri1Cookie, 'VERIFY_ROUTE', {
            id: dispatch1Id,
            version: 1,
            available: true,
            source: 'Verificación de campo antes del retiro',
            location: 'Av. Grau Piura',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(bri1Cookie, 'WITHDRAW', {
            id: dispatch1Id,
            version: 2,
            complete: true,
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(bri1Cookie, 'DISPATCH_INCIDENT', {
            id: dispatch1Id,
            version: 3,
            kind: 'RUTA_BLOQUEADA',
            reason: 'Puente inundado temporalmente',
            location: 'Puente Sánchez Cerro',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(bri1Cookie, 'OFFER_HANDOFF', {
            id: dispatch1Id,
            version: 4,
            brigadeId: bri2OrgId,
            reason: 'Necesitamos apoyo con camioneta 4x4',
            location: 'Puente Sánchez Cerro',
          })
        ).statusCode,
        200,
      );
      const bri2Notifs = await listNotifs(bri2Cookie);
      assert.ok(bri2Notifs.items.some((n) => n.category === 'handoffs' && n.tone === 'urgent'));

      assert.equal(
        (
          await action(bri1Cookie, 'VERIFY_ROUTE', {
            id: dispatch1Id,
            version: 5,
            available: true,
            source: 'Policía de tránsito confirmó paso libre',
            location: 'Av. Grau',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(bri1Cookie, 'RESUME_DISPATCH', {
            id: dispatch1Id,
            version: 6,
            reason: 'Vía despejada',
            location: 'Av. Grau',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(bri1Cookie, 'REQUEST_RETURN', {
            id: dispatch1Id,
            version: 7,
            reason: 'Sobró 2 bidones sin entregar',
            location: 'Almacén Piura Centro',
            lines: [{ productId: 'agua', quantity: 2 }],
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(ongPiuraCookie, 'ACCEPT_RETURN', {
            id: dispatch1Id,
            version: 8,
            reason: 'Bidones recibidos intactos en almacén',
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await action(bri1Cookie, 'ARRIVE', {
            id: dispatch1Id,
            version: 9,
            location: 'Plaza de Armas Piura',
          })
        ).statusCode,
        200,
      );
      // Partial then final receipt with 1 damaged unit -> triggers replacement authorization
      const rxPartial = await action(comCookie, 'RECEIVE', {
        id: dispatch1Id,
        version: 0,
        final: false,
        observation: 'Conteo inicial',
        lines: [{ productId: 'agua', conforming: 10, missing: 0, damaged: 0, wrong: 0 }],
      });
      assert.equal(rxPartial.statusCode, 200);
      const rxFinal = await action(comCookie, 'RECEIVE', {
        id: dispatch1Id,
        version: 1,
        final: true,
        observation: '1 bidón roto en traslado',
        lines: [
          {
            productId: 'agua',
            conforming: 7,
            missing: 0,
            damaged: 1,
            wrong: 0,
            reason: 'Bidón rajado',
          },
        ],
      });
      assert.equal(rxFinal.statusCode, 200);
      const receiptId = rxFinal.json().receiptId as string;
      const authRep = await action(comCookie, 'AUTHORIZE_REPLACEMENT', {
        id: receiptId,
        version: 2,
        reason: 'Se requiere reponer bidón dañado',
      });
      assert.equal(authRep.statusCode, 200);

      // Failed withdrawal scenario on req2 -> notifies ONG & COM with RETIRO_IMPOSIBLE
      const commit2 = await action(ongPiuraCookie, 'COMMIT_SUPPORT', {
        id: req2Id,
        version: 1,
        warehouseId: whId,
        lines: [{ productId: 'frazada', quantity: 10 }],
      });
      assert.equal(commit2.statusCode, 200);
      const assignment2Id = commit2.json().id as string;
      assert.equal(
        (
          await action(ongPiuraCookie, 'PREPARE_DELIVERY', {
            id: assignment2Id,
            version: 1,
            confirmed: true,
          })
        ).statusCode,
        200,
      );
      const claim2 = await action(bri1Cookie, 'CLAIM_DELIVERY', {
        id: assignment2Id,
        version: 2,
        capacityConfirmed: true,
      });
      assert.equal(claim2.statusCode, 200);
      const dispatch2Id = claim2.json().id as string;
      assert.equal(
        (
          await action(bri1Cookie, 'WITHDRAW', {
            id: dispatch2Id,
            version: 1,
            complete: false,
            lines: [{ productId: 'frazada', quantity: 0 }],
            reason: 'Almacén cerrado por emergencia local',
          })
        ).statusCode,
        200,
      );

      // Verify notifications arrived across ONG, BRI, COM
      const ongFinal = await listNotifs(ongPiuraCookie);
      assert.ok(ongFinal.items.some((n) => n.title.includes('Traslado asumido')));
      assert.ok(ongFinal.items.some((n) => n.title.includes('Incidencia en ruta')));
      assert.ok(ongFinal.items.some((n) => n.title.includes('Devolución solicitada')));
      assert.ok(ongFinal.items.some((n) => n.title.includes('Reposición autorizada')));
      assert.ok(ongFinal.items.some((n) => n.title.includes('Retiro imposible')));

      const bri1Final = await listNotifs(bri1Cookie);
      assert.ok(bri1Final.items.some((n) => n.title.includes('Devolución confirmada')));
      assert.ok(bri1Final.items.some((n) => n.title.includes('Reposición autorizada')));

      const comFinal = await listNotifs(comCookie);
      assert.ok(comFinal.items.some((n) => n.title.includes('La brigada llegó al punto')));
      assert.ok(comFinal.items.some((n) => n.title.includes('Retiro fallido en almacén')));

      // Verify security boundaries: unauthenticated 401, cross-site CSRF 403, IDOR mark-read blocked, email bypass blocked
      for (const [method, endpoint] of [
        ['GET', '/api/notifications/summary'],
        ['GET', '/api/notifications'],
        ['POST', '/api/notifications/read-all'],
        ['GET', '/api/account/notification-preferences'],
        ['POST', '/api/account/notification-preferences'],
      ] as const) {
        const unauth = await app.inject({ method, url: endpoint });
        assert.equal(unauth.statusCode, 401, `Se esperaba 401 en ${method} ${endpoint}`);
      }

      const csrfNotif = await app.inject({
        method: 'POST',
        url: '/api/notifications/read-all',
        headers: { cookie: ongPiuraCookie, 'sec-fetch-site': 'cross-site' },
      });
      assert.equal(csrfNotif.statusCode, 403);

      const ongUnreadBeforeIdor = (await summaryNotifs(ongPiuraCookie)).unreadCount;
      const victimNotif = ongFinal.items.find((n) => n.readAt === null);
      assert.ok(victimNotif);
      const idorAttempt = await app.inject({
        method: 'POST',
        url: `/api/notifications/${victimNotif.id}/read`,
        headers: { cookie: ongCuscoCookie },
      });
      assert.equal(idorAttempt.statusCode, 200);
      assert.equal(
        (await summaryNotifs(ongPiuraCookie)).unreadCount,
        ongUnreadBeforeIdor,
        'Otra cuenta no debe poder marcar como leída una notificación ajena',
      );

      // Direct API bypass attempting to activate email while mailChannelAvailable=false is rejected
      const bypassEmailEnable = await app.inject({
        method: 'POST',
        url: '/api/account/notification-preferences',
        headers: { cookie: ongCuscoCookie },
        payload: {
          categories: {},
          departments: ['ALL'],
          emailEnabled: true,
          emailAddress: 'directo@ong.pe',
          emailMode: 'smart',
        },
      });
      assert.equal(bypassEmailEnable.statusCode, 422);

      // Even if emailAddress is sent with emailEnabled=false while mailChannelAvailable=false, no PII email is stored
      const noEmailPersist = await app.inject({
        method: 'POST',
        url: '/api/account/notification-preferences',
        headers: { cookie: ongCuscoCookie },
        payload: {
          categories: {},
          departments: ['ALL'],
          emailEnabled: false,
          emailAddress: 'no-guardar@ong.pe',
          emailMode: 'smart',
        },
      });
      assert.equal(noEmailPersist.statusCode, 200);
      assert.equal(noEmailPersist.json().preferences.emailAddress, null);

      // Verify tables live in schema `identity` AND work under Oracle-equivalent least-privilege role
      const schemaCheck = await pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'identity'
           AND table_name IN ('notifications', 'notification_preferences')
         ORDER BY table_name`,
      );
      assert.deepEqual(
        schemaCheck.rows.map((r) => r.table_name),
        ['notification_preferences', 'notifications'],
      );

      const restrictedRole = 'alivia_app_test_' + randomUUID().replaceAll('-', '').slice(0, 12);
      const client = await pool.connect();
      try {
        await client.query(`CREATE ROLE ${restrictedRole} NOLOGIN`);
        await client.query(
          `GRANT USAGE ON SCHEMA public, identity, org, logistics, audit, territory TO ${restrictedRole}`,
        );
        await client.query(`GRANT SELECT ON public.alivia_migrations TO ${restrictedRole}`);
        await client.query(
          `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA identity, org, logistics TO ${restrictedRole}`,
        );
        await client.query(
          `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA identity, org, logistics TO ${restrictedRole}`,
        );
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${restrictedRole}`);
        const {
          rows: [privCheck],
        } = await client.query<{ ready: boolean }>(
          `SELECT
             EXISTS (SELECT 1 FROM public.alivia_migrations WHERE name='0016_notifications.sql')
             AND has_table_privilege('identity.notifications','SELECT,INSERT,UPDATE,DELETE')
             AND has_table_privilege('identity.notification_preferences','SELECT,INSERT,UPDATE') AS ready`,
        );
        assert.equal(privCheck?.ready, true);
        const {
          rows: [sampleRow],
        } = await client.query<{ id: string }>('SELECT id FROM identity.notifications LIMIT 1');
        assert.ok(sampleRow?.id);
        await client.query('ROLLBACK');
      } finally {
        await client.query(`DROP OWNED BY ${restrictedRole}`).catch(() => {});
        await client.query(`DROP ROLE IF EXISTS ${restrictedRole}`).catch(() => {});
        client.release();
      }
    } finally {
      await app.close();
      await pool.end();
      await system.query('DROP DATABASE IF EXISTS ' + tempDb + ' WITH (FORCE)');
      await system.end();
    }
  },
);
