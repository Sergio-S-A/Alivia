import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { connect, transaction, type Pool } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';
import { objectStorage, type ObjectStorage } from '../src/infra/storage.ts';
import { bootstrapAdministrator } from '../src/modules/identity/repository.ts';
import { territoryRows } from '../src/modules/territory/repository.ts';

const dbUrl = process.env.ALIVIA_TEST_DATABASE_URL;
const storageEndpoint = process.env.ALIVIA_TEST_S3_ENDPOINT;
const bucket = process.env.ALIVIA_TEST_S3_BUCKET;
const key = process.env.ALIVIA_TEST_S3_ACCESS_KEY_ID;
const secret = process.env.ALIVIA_TEST_S3_SECRET_ACCESS_KEY;
const origin = 'http://127.0.0.1:4191';
const password = 'Alivia-solo-pruebas-locales-2026';
const district = {
  countryCode: 'PE',
  departmentCode: '20',
  provinceCode: '2001',
  districtCode: '200104',
  catalogVersion: territoryRows('departments').version,
};
const pin = {
  latitude: -5.201467,
  longitude: -80.622789,
  reference: 'Referencia de prueba en Castilla',
};
const water = 'agua',
  blanket = 'frazada';
const lotDate = new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10);
let system: Pool,
  pool: Pool,
  app: FastifyInstance,
  storage: ObjectStorage | undefined,
  database: string;
let admin: string,
  community: string,
  ngo: string,
  brigade: string,
  otherBrigade: string,
  otherCommunity: string;
let communityId: string,
  ngoId: string,
  brigadeId: string,
  otherBrigadeId: string,
  centerId: string,
  warehouseId: string;
let firstLot: string,
  otherLot: string,
  requestId: string,
  trackingCode: string,
  preparedId: string,
  dispatchId: string,
  receiptId: string,
  evidenceId: string;

before(async () => {
  assert(dbUrl, 'Configura ALIVIA_TEST_DATABASE_URL para ejecutar la integración PostgreSQL.');
  if ([storageEndpoint, bucket, key, secret].some(Boolean)) {
    assert(
      storageEndpoint && bucket && key && secret,
      'Configura las cuatro variables ALIVIA_TEST_S3_* para comprobar las evidencias.',
    );
  }
  const url = new URL(dbUrl);
  database = 'alivia_test_' + randomUUID().replaceAll('-', '').slice(0, 16);
  system = connect(url.href);
  await system.query('CREATE DATABASE ' + database);
  url.pathname = '/' + database;
  pool = connect(url.href);
  await migrate(pool);
  await migrate(pool);
  if (storageEndpoint && bucket && key && secret)
    storage = objectStorage({
      endpoint: storageEndpoint,
      bucket,
      accessKeyId: key,
      secretAccessKey: secret,
    });
  await transaction(pool, (db) =>
    bootstrapAdministrator(db, {
      name: 'Administración sintética',
      username: 'admin_integracion',
      password,
    }),
  );
  app = await buildApp({
    pool,
    origin,
    invitationSecret: 'secreto-sintetico-de-integracion-alivia-unicamente',
    storage,
  });
});

after(async () => {
  try {
    await app?.close();
    storage?.close();
    await pool?.end();
    if (system && database) await system.query('DROP DATABASE IF EXISTS ' + database);
  } finally {
    await system?.end();
  }
});

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  options: { cookie?: string; body?: object; key?: string; origin?: string; expect?: number } = {},
) {
  const res = await app.inject({
    method,
    url: '/api/v2' + path,
    headers: {
      origin: options.origin ?? origin,
      'x-request-id': options.key ?? randomUUID(),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    ...(options.body ? { payload: options.body } : {}),
  });
  if (options.expect !== undefined)
    assert.equal(
      res.statusCode,
      options.expect,
      method + ' ' + path + ': ' + res.body.slice(0, 300),
    );
  return res;
}
const read = (path: string, cookie?: string, expect = 200) => call('GET', path, { cookie, expect });
const post = (path: string, cookie: string | undefined, body: object, expect = 200, key?: string) =>
  call('POST', path, { cookie, body, expect, key });
const patch = (path: string, cookie: string, body: object, expect = 200) =>
  call('PATCH', path, { cookie, body, expect });
const put = (path: string, cookie: string, body: object, expect = 200) =>
  call('PUT', path, { cookie, body, expect });
const cookieOf = (r: { headers: Record<string, unknown> }) =>
  String(r.headers['set-cookie']).split(';')[0];
async function signedIn(username: string, role: string) {
  const response = await post('/auth/login', undefined, { username, password });
  assert.equal(response.json().user.role, role);
  assert.match(String(response.headers['set-cookie']), /HttpOnly/i);
  assert.match(String(response.headers['set-cookie']), /SameSite=Strict/i);
  return cookieOf(response);
}

async function createOrganization(role: 'COM' | 'ONG' | 'BRI', name: string, viaInvite = false) {
  let invitationToken;
  if (viaInvite) {
    const { id } = (await post('/invitations', admin, { username: name, role }, 201)).json();
    const link = (await read('/invitations/' + id + '/link', admin)).json();
    invitationToken = link.token;
    assert.equal(
      (await post('/invitations/preview', undefined, { token: invitationToken })).json().role,
      role,
    );
    const {
      rows: [row],
    } = await pool.query(
      "SELECT token_hash, (SELECT count(*)::int FROM audit.idempotency WHERE response ? 'token') AS leaks FROM identity.invitations WHERE id=$1",
      [id],
    );
    assert.notEqual(row.token_hash, invitationToken);
    assert.equal(row.leaks, 0);
  }
  const reg = await post(
    '/auth/register',
    undefined,
    { name, username: name, password, role, invitationToken },
    201,
  );
  assert.equal(reg.json().user.role, 'PENDING');
  const ownCookie = cookieOf(reg);
  const profile = {
    kind: role,
    name,
    area: district,
    ...(role === 'COM' ? { location: pin } : { contact: '999123456' }),
  };
  const { id, organizationId } = (await post('/admissions', ownCookie, profile, 201)).json();
  const orgId = viaInvite
    ? organizationId
    : (await post('/admissions/' + id + '/review', admin, { approved: true })).json()
        .organizationId;
  assert(orgId);
  return { cookie: await signedIn(name, role), id: orgId };
}

const requestPayload = (quantity: number, productId = blanket) => ({
  centerId,
  destinationConfirmed: true,
  destinationVersion: 1,
  population: null,
  situation: 'Atención sintética',
  lines: [{ productId, quantity }],
  duplicateReason: 'Otro sector dentro de la comunidad de prueba.',
});
const support = (id: string, quantity: number, productId = blanket) => ({
  version: 1,
  warehouseId: id,
  lines: [{ productId, quantity }],
});
const verification = (version: number) => ({
  version,
  available: true,
  source: 'Comprobación sintética',
  location: 'Origen',
});

test('contratos, autenticación, roles, invitaciones y altas verificadas de Piura', async () => {
  const spec = await app.inject('/docs/json');
  assert.equal(spec.statusCode, 200);
  const paths = spec.json().paths;
  assert(paths['/api/v2/health']);
  assert(
    paths['/api/v2/dispatches/{id}/receipts'].post.parameters.some(
      (p: { in: string; name: string }) => p.in === 'header' && p.name === 'x-request-id',
    ),
  );
  assert(Object.keys(paths).length >= 50);
  assert.equal((await read('/health')).json().database, 'PostgreSQL 16');
  assert.equal((await read('/products')).json().items.length, 9);
  assert.equal((await read('/territory/provinces?parent=20')).json().items.length, 8);
  assert.equal(
    (await read('/territory/district/200104')).json().features[0].properties.code,
    '200104',
  );
  await read('/territory/district/209999', undefined, 404);
  await post(
    '/auth/register',
    undefined,
    { name: 'Inválida', username: 'prueba_admin', password, role: 'ADMIN' },
    422,
  );
  await post('/auth/login', undefined, { username: 'desconocido', password }, 401);
  await call('POST', '/auth/login', {
    origin: 'https://example.invalid',
    body: { username: 'admin_integracion', password },
    expect: 403,
  });
  await read('/auth/session', undefined, 401);
  admin = await signedIn('admin_integracion', 'ADMIN');
  assert.deepEqual(
    (await read('/diagnostics', admin)).json().migrations.map(({ name }: { name: string }) => name),
    [
      '0001_core.sql',
      '0002_lot_versions.sql',
      '0003_sqlite_history.sql',
      '0004_web_contract.sql',
      '0005_imported_profiles.sql',
      '0006_stabilization.sql',
      '0007_preprod_refinements.sql',
      '0008_admin_delegation.sql',
      '0009_soft_delete_uniqueness.sql',
      '0010_scalability_indexes.sql',
    ],
  );
  await assert.rejects(
    transaction(pool, (db) =>
      bootstrapAdministrator(db, { name: 'Segunda', username: 'admin_repetido', password }),
    ),
    /provisionada/,
  );
  ({ cookie: community, id: communityId } = await createOrganization('COM', 'comunidad_piura'));
  ({ cookie: ngo, id: ngoId } = await createOrganization('ONG', 'ong_piura', true));
  ({ cookie: brigade, id: brigadeId } = await createOrganization('BRI', 'brigada_piura'));
  ({ cookie: otherBrigade, id: otherBrigadeId } = await createOrganization('BRI', 'brigada_apoyo'));
  ({ cookie: otherCommunity } = await createOrganization('COM', 'comunidad_vecina'));
  await read('/diagnostics', community, 403);
  await post(
    '/admissions',
    community,
    {
      kind: 'COM',
      name: 'Fuera de Piura',
      area: district,
      location: { latitude: -12.05, longitude: -77.05, reference: 'Lima' },
    },
    422,
  );
  await post(
    '/admissions',
    ngo,
    {
      kind: 'ONG',
      name: 'Fuera de Piura',
      area: { ...district, departmentCode: '15' },
      contact: '999123456',
    },
    422,
  );
  await post(
    '/admissions',
    brigade,
    {
      kind: 'BRI',
      name: 'Distrito inválido',
      area: { ...district, provinceCode: '2008' },
      contact: '999123456',
    },
    422,
  );
  await post(
    '/admissions',
    ngo,
    { kind: 'ONG', name: 'Contacto inválido', area: district, contact: '123' },
    422,
  );
  const rejected = (
    await post(
      '/admissions',
      ngo,
      { kind: 'ONG', name: 'Alta de prueba', area: district, contact: '999900000' },
      201,
    )
  ).json();
  await post('/admissions/' + rejected.id + '/review', ngo, { approved: true }, 403);
  await post('/admissions/' + rejected.id + '/review', admin, { approved: false }, 422);
  await post('/admissions/' + rejected.id + '/review', admin, {
    approved: false,
    reason: 'Registro sintético rechazado',
  });
  await post('/admissions/' + rejected.id + '/review', admin, { approved: true }, 409);
  await post(
    '/invitations',
    community,
    { username: 'invalido', role: 'BRI', organizationId: brigadeId, permissions: ['transfers'] },
    403,
  );
  await post(
    '/invitations',
    community,
    { username: 'invalido', role: 'COM', organizationId: communityId, permissions: ['transfers'] },
    403,
  );
  const revoked = (
    await post('/invitations', admin, { username: 'revocado', role: 'BRI' }, 201)
  ).json().id;
  const revokedToken = (await read('/invitations/' + revoked + '/link', admin)).json().token;
  await post('/invitations/' + revoked + '/revoke', admin, {});
  await post('/invitations/preview', undefined, { token: revokedToken }, 410);
  const member = (
    await post(
      '/invitations',
      ngo,
      {
        username: 'comunidad_piura',
        role: 'ONG',
        organizationId: ngoId,
        permissions: ['contributions'],
      },
      201,
    )
  ).json().id;
  const token = (await read('/invitations/' + member + '/link', ngo)).json().token;
  await read('/invitations/' + member + '/link', brigade, 404);
  await post('/invitations/accept', otherCommunity, { token }, 403);
  await post('/invitations/accept', community, { token });
  await post('/invitations/accept', community, { token }, 410);
  const contexts = (await read('/auth/session', community)).json().user.contexts;
  const membership = contexts.find((c: { role: string }) => c.role === 'ONG').membershipId;
  const switched = (await put('/auth/context', community, { membershipId: membership })).json()
    .user;
  assert.equal(switched.role, 'ONG');
  assert.deepEqual(switched.permissions, ['contributions']);
  await put('/auth/context', community, { membershipId: randomUUID() }, 403);
  await put('/auth/primary-role', community, { role: 'BRI' }, 403);
  await put('/auth/primary-role', community, { role: 'ONG' });
  community = await signedIn('comunidad_piura', 'ONG');
  await put('/auth/context', community, {
    membershipId: contexts.find((c: { role: string }) => c.role === 'COM').membershipId,
  });
  await put('/auth/primary-role', community, { role: 'COM' });
  const memberList = (await read('/organizations/' + ngoId + '/members', ngo)).json();
  await patch('/organizations/' + ngoId + '/members/' + membership, ngo, {
    version: 1,
    active: false,
    permissions: [],
  });
  assert.equal(memberList.total, 2);
  await read('/organizations/' + ngoId + '/members', otherCommunity, 403);
  const adminAccounts = (await read('/accounts?pageSize=2', admin)).json();
  assert.equal(adminAccounts.items.length, 2);
  assert.equal(adminAccounts.total, 6);
  await read('/accounts?pageSize=51', admin, 422);
  ({ id: centerId } = (
    await post(
      '/places',
      community,
      { name: 'Punto comunal', function: 'Recepción', location: pin },
      201,
    )
  ).json());
  ({ id: warehouseId } = (
    await post('/places', ngo, { name: 'Acopio Piura', location: pin }, 201)
  ).json());
  await post(
    '/places',
    ngo,
    { name: 'Puesto fuera de Piura', location: { ...pin, latitude: -12.1, longitude: -77.1 } },
    422,
  );
  await post('/places', brigade, { name: 'Puesto no autorizado', location: pin }, 403);
  await patch(
    '/places/' + centerId,
    otherCommunity,
    { name: 'Ajeno', active: true, version: 1, function: 'Recepción', location: pin },
    404,
  );
});

test('prioridad, reserva concurrente, lotes y idempotencia sobre PostgreSQL real', async () => {
  const ask = (qty: number, product = blanket) =>
    post('/requests', community, requestPayload(qty, product), 201);
  ({ id: requestId, code: trackingCode } = (await ask(80)).json());
  const high = (await ask(3, water)).json().id;
  const second = (await ask(80)).json().id;
  assert.equal((await read('/requests', ngo)).json().items[0].id, high);
  await post('/requests', community, { ...requestPayload(1), duplicateReason: undefined }, 409);
  await post('/requests', otherCommunity, requestPayload(2), 404);
  await post('/requests', ngo, requestPayload(2), 403);
  await post('/requests', community, { ...requestPayload(1), destinationVersion: 2 }, 409);
  await post(
    '/requests',
    community,
    { ...requestPayload(1), lines: [{ productId: 'inexistente', quantity: 1 }] },
    422,
  );
  await patch(
    '/requests/' + high,
    otherCommunity,
    {
      version: 1,
      population: null,
      situation: 'Otra',
      reason: 'Prueba',
      lines: [{ productId: water, quantity: 2 }],
    },
    404,
  );
  await patch('/requests/' + high, community, {
    version: 1,
    population: null,
    situation: 'Revisión',
    reason: 'Conteo confirmado',
    lines: [{ productId: water, quantity: 3 }],
  });
  assert.equal(
    (await read('/requests/' + high + '/revisions', community)).json().items[0].version,
    1,
  );
  await read('/requests/' + high + '/revisions', ngo, 403);
  await post('/lots', ngo, { warehouseId, productId: water, quantity: 10 }, 422);
  await post('/lots', ngo, { warehouseId, productId: water, quantity: 10, expiry: lotDate }, 201);
  ({ id: firstLot } = (
    await post('/lots', ngo, { warehouseId, productId: blanket, quantity: 100 }, 201)
  ).json());
  await put('/stock/caps', ngo, {
    productId: blanket,
    maxQuantity: 80,
    reason: 'Distribución del almacén',
  });
  const secondConnection = await signedIn('ong_piura', 'ONG');
  const keys = [randomUUID(), randomUUID()];
  const routes = [requestId, second].map((id) => '/requests/' + id + '/commit');
  const attempts = await Promise.all(
    routes.map((path, i) =>
      call('POST', path, {
        cookie: i === 0 ? ngo : secondConnection,
        body: support(warehouseId, 80),
        key: keys[i],
      }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [201, 409]);
  const winner = attempts.findIndex((r) => r.statusCode === 201);
  preparedId = attempts[winner].json().id;
  const selected = routes[winner],
    selectedKey = keys[winner];
  assert.equal(
    (await post(selected, ngo, support(warehouseId, 80), 201, selectedKey)).json().id,
    preparedId,
  );
  await post(selected, ngo, support(warehouseId, 79), 409, selectedKey);
  await post(selected, community, support(warehouseId, 80), 403, selectedKey);
  if (winner !== 0) {
    requestId = second;
    trackingCode = (await read('/requests/' + requestId, community)).json().public_code;
  }
  const {
    rows: [lot],
  } = await pool.query('SELECT physical,reserved FROM logistics.lots WHERE id=$1', [firstLot]);
  assert.deepEqual(lot, { physical: 100, reserved: 80 });
  await patch(
    '/lots/' + firstLot,
    ngo,
    { version: 2, physical: 79, reason: 'Conteo imposible' },
    409,
  );
  await patch('/lots/' + firstLot, ngo, {
    version: 2,
    condition: 'DANADO',
    reason: 'Dañado en almacén',
  });
  await post('/assignments/' + preparedId + '/prepare', ngo, { version: 1, confirmed: true }, 409);
  ({ id: otherLot } = (
    await post('/lots', ngo, { warehouseId, productId: blanket, quantity: 100 }, 201)
  ).json());
  await post('/assignments/' + preparedId + '/reservation', ngo, {
    version: 1,
    mode: 'SUBSTITUTE',
    reason: 'Sustitución por lote apto',
  });
  await patch(
    '/requests/' + requestId,
    community,
    {
      version: 1,
      population: 1,
      situation: 'Reducción',
      reason: 'Conteo',
      lines: [{ productId: blanket, quantity: 79 }],
    },
    409,
  );
  await post('/assignments/' + preparedId + '/prepare', ngo, { version: 2, confirmed: true });
  assert.equal((await read('/pickups', brigade)).json().items[0].version, 3);
  await post(
    '/pickups/' + preparedId + '/claim',
    ngo,
    { version: 3, capacityConfirmed: true },
    403,
  );
  const claims = await Promise.all(
    [brigade, otherBrigade].map((cookie) =>
      call('POST', '/pickups/' + preparedId + '/claim', {
        cookie,
        body: { version: 3, capacityConfirmed: true },
      }),
    ),
  );
  assert.deepEqual(claims.map((r) => r.statusCode).sort(), [201, 409]);
  const index = claims.findIndex((r) => r.statusCode === 201);
  dispatchId = claims[index].json().id;
  if (index === 1) {
    [brigade, otherBrigade] = [otherBrigade, brigade];
    [brigadeId, otherBrigadeId] = [otherBrigadeId, brigadeId];
  }
  await patch(
    '/organizations/' + ngoId + '/state',
    admin,
    { version: 1, active: false, reason: 'Aporte pendiente' },
    409,
  );
  await patch(
    '/places/' + warehouseId,
    ngo,
    { name: 'Movido', location: { ...pin, longitude: -80.63 }, version: 1, active: true },
    409,
  );
  await assert.rejects(
    pool.query("UPDATE audit.events SET event_type='ALTERADO'"),
    /solo inserciones/,
  );
  await assert.rejects(
    pool.query('UPDATE logistics.lots SET reserved=physical+1 WHERE id=$1', [otherLot]),
    /check constraint/,
  );
});

test('custodia, recepción parcial y final, reposición, comprobantes y transparencia', async () => {
  const path = '/dispatches/' + dispatchId;
  await post(path + '/withdraw', brigade, { version: 1, complete: true }, 409);
  await post(path + '/route-verification', otherBrigade, verification(1), 404);
  await post(path + '/route-verification', brigade, verification(1));
  await post(
    path + '/withdraw',
    brigade,
    {
      version: 2,
      complete: false,
      lines: [{ productId: blanket, quantity: 90 }],
      reason: 'Error de prueba',
    },
    422,
  );
  await post(path + '/withdraw', brigade, {
    version: 2,
    complete: false,
    lines: [{ productId: blanket, quantity: 70 }],
    reason: 'Retiro parcial',
  });
  await post(path + '/incidents', brigade, {
    version: 3,
    kind: 'RUTA_BLOQUEADA',
    reason: 'Bloqueo temporal',
    location: 'Ruta',
  });
  await post(path + '/arrive', brigade, { version: 4 }, 409);
  await post(
    path + '/resume',
    brigade,
    { version: 4, reason: 'Ruta revisada', location: 'Ruta' },
    409,
  );
  await post(path + '/route-verification', brigade, verification(4));
  await post(path + '/resume', brigade, { version: 5, reason: 'Ruta revisada', location: 'Ruta' });
  await post(path + '/handoffs', brigade, {
    version: 6,
    brigadeId: otherBrigadeId,
    reason: 'Relevo',
    location: 'Ruta',
  });
  assert.equal((await read(path, otherBrigade)).json().pendingHandoff.to_brigade, otherBrigadeId);
  await post(
    path + '/handoffs/accept',
    brigade,
    { version: 7, reason: 'No autorizada', location: 'Ruta' },
    404,
  );
  await post(path + '/handoffs/accept', otherBrigade, {
    version: 7,
    reason: 'Acepto',
    location: 'Ruta',
  });
  await post(path + '/arrive', brigade, { version: 8 }, 404);
  await post(path + '/arrive', otherBrigade, { version: 8, location: 'Punto comunal' });
  const receiptBody = (
    version: number,
    final: boolean,
    conforming: number,
    damaged = 0,
    missing = 0,
    reason?: string,
  ) => ({
    version,
    final,
    lines: [{ productId: blanket, conforming, damaged, wrong: 0, missing, reason }],
  });
  await post(path + '/receipts', otherCommunity, receiptBody(0, false, 20), 404);
  await post(
    path + '/receipts',
    community,
    receiptBody(0, false, 20, 0, 1, 'Faltan unidades'),
    422,
  );
  await post(path + '/receipts', community, receiptBody(0, true, 20), 422);
  const partial = await post(path + '/receipts', community, receiptBody(0, false, 20));
  receiptId = partial.json().id;
  await read('/receipts/' + receiptId + '/acta.pdf', community, 404);
  const returnRequest = (
    await post(path + '/returns', otherBrigade, {
      version: 10,
      reason: 'Devolución al acopio',
      location: 'Punto',
      lines: [{ productId: blanket, quantity: 5 }],
    })
  ).json();
  await post(path + '/receipts', community, receiptBody(1, true, 45), 409);
  await post(path + '/returns/accept', ngo, {
    version: 11,
    returnId: returnRequest.returnId,
    reason: 'Se comprobó el retorno',
  });
  await post(path + '/receipts', community, receiptBody(1, true, 43, 1, 1), 422);
  let evidenceIds: string[] = [];
  if (storage) {
    const sample = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=',
      'base64',
    );
    const body = {
      name: 'comprobante.png',
      mimeType: 'image/png',
      size: sample.length,
      sha256: createHash('sha256').update(sample).digest('hex'),
    };
    await post(path + '/evidence', community, { ...body, size: 1_500_001 }, 422);
    ({ id: evidenceId } = (await post(path + '/evidence', community, body, 201)).json());
    const signed = (await read('/evidence/' + evidenceId + '/upload-url', community)).json();
    const uploadUrl = new URL(signed.url);
    assert.equal(uploadUrl.origin, new URL(storageEndpoint!).origin);
    assert.match(uploadUrl.searchParams.get('X-Amz-SignedHeaders')!, /content-type/);
    const preflight = await fetch(uploadUrl, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert(preflight.ok, `El bucket rechazó la solicitud CORS. HTTP ${preflight.status}`);
    assert([origin, '*'].includes(preflight.headers.get('access-control-allow-origin') ?? ''));
    assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /\bPUT\b/i);
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /content-type|\*/i);
    await read('/evidence/' + evidenceId + '/upload-url', otherCommunity, 404);
    await post(
      path + '/receipts',
      community,
      { ...receiptBody(1, true, 43, 1, 1, 'Diferencias verificadas'), evidenceIds: [evidenceId] },
      409,
    );
    const corrupt = Buffer.from(sample);
    corrupt[corrupt.length - 1] ^= 1;
    const bad = await fetch(signed.url, { method: 'PUT', body: corrupt, headers: signed.headers });
    assert(bad.ok, `La carga firmada devolvió HTTP ${bad.status}.`);
    await post(
      path + '/receipts',
      community,
      { ...receiptBody(1, true, 43, 1, 1, 'Diferencias verificadas'), evidenceIds: [evidenceId] },
      422,
    );
    const uploaded = await fetch(signed.url, {
      method: 'PUT',
      body: sample,
      headers: signed.headers,
    });
    assert(uploaded.ok, `La carga firmada devolvió HTTP ${uploaded.status}.`);
    evidenceIds = [evidenceId];
  } else {
    await post(
      path + '/evidence',
      community,
      { name: 'evidencia.png', mimeType: 'image/png', size: 9, sha256: 'a'.repeat(64) },
      503,
    );
  }
  await post(path + '/receipts', community, {
    ...receiptBody(1, true, 43, 1, 1, 'Diferencias verificadas'),
    evidenceIds,
  });
  await post(path + '/receipts', community, receiptBody(2, true, 0), 409);
  assert.equal((await read('/receipts/' + receiptId, community)).json().lines[0].conforming, 63);
  await read('/receipts/' + receiptId + '/acta.pdf', ngo, 403);
  assert.equal(
    (await read('/receipts/' + receiptId + '/acta.pdf', community)).rawPayload
      .subarray(0, 5)
      .toString(),
    '%PDF-',
  );
  assert.equal(
    (await read('/receipts/' + receiptId + '/manifiesto.xlsx', community)).rawPayload
      .subarray(0, 2)
      .toString(),
    'PK',
  );
  if (evidenceIds.length) {
    await read('/evidence/' + evidenceId + '/download-url', undefined, 401);
    await read('/evidence/' + evidenceId + '/download-url', otherCommunity, 404);
    const signed = (await read('/evidence/' + evidenceId + '/download-url', ngo)).json();
    const downloadUrl = new URL(signed.url);
    assert.equal(downloadUrl.origin, new URL(storageEndpoint!).origin);
    const downloaded = await fetch(downloadUrl);
    assert(downloaded.ok);
    assert.equal(downloaded.headers.get('content-type'), 'image/png');
    const hash = createHash('sha256')
      .update(Buffer.from(await downloaded.arrayBuffer()))
      .digest('hex');
    const {
      rows: [metadata],
    } = await pool.query(
      'SELECT sha256,storage_key,size_bytes FROM logistics.evidence_files WHERE id=$1',
      [evidenceId],
    );
    assert.equal(hash, metadata.sha256);
    assert.match(metadata.storage_key, /^receipts\//);
    downloadUrl.search = '';
    const anonymous = await fetch(downloadUrl, { redirect: 'manual' });
    assert(
      anonymous.status >= 400 && anonymous.status < 500,
      `El objeto S3 debe estar protegido. Acceso sin firma HTTP ${anonymous.status}.`,
    );
    await anonymous.body?.cancel();
  }
  await post('/receipts/' + receiptId + '/replacements', community, {
    version: 2,
    reason: 'Reposición de diferencias',
  });
  await post(
    '/receipts/' + receiptId + '/replacements',
    community,
    { version: 3, reason: 'Duplicado' },
    409,
  );
  const view = () => read('/requests/' + requestId, community).then((r) => r.json());
  const before = (await view()).balance[0];
  const current = (await read(path, otherBrigade)).json();
  await post(path + '/losses', ngo, {
    version: current.version,
    reason: 'Faltante conciliado',
    location: 'Destino',
    lines: [{ productId: blanket, quantity: 1 }],
  });
  assert.equal((await view()).balance[0].pending, before.pending);
  const tracking = (await read('/public/track/' + trackingCode)).json();
  assert.equal(tracking.lines[0].received, 63);
  assert(!JSON.stringify(tracking).includes('Referencia de prueba'));
  assert(!JSON.stringify(tracking).includes('community_id'));
  assert.equal((await read('/public/transactions?pageSize=2')).json().items.length, 2);
  assert.match(
    (await read('/public/transactions.csv')).body,
    /Fecha,Categoría,Registro,Seguimiento/,
  );
  await read('/audit', admin);
  await read('/audit', ngo, 403);
  assert((await read('/dispatches?x=1', otherBrigade)).json().total >= 1);
  assert.equal((await read('/accounts', admin)).json().pageSize, 10);
});
