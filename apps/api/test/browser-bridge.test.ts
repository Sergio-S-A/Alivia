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
