import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { connect, transaction, type Pool } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';
import { objectStorage, type ObjectStorage } from '../src/infra/storage.ts';
import {
  bootstrapAdministrator,
  readSession,
  reopenInvitation,
} from '../src/modules/identity/repository.ts';
import {
  confirmEvidenceUploads,
  reserveUpload,
  signedDownload,
  signedUpload,
} from '../src/modules/receipts/repository.ts';
import { territoryRows } from '../src/modules/territory/repository.ts';

const dbUrl = process.env.ALIVIA_TEST_DATABASE_URL;
const storageEndpoint = process.env.ALIVIA_TEST_S3_ENDPOINT;
const bucket = process.env.ALIVIA_TEST_S3_BUCKET;
const key = process.env.ALIVIA_TEST_S3_ACCESS_KEY_ID;
const secretKey = process.env.ALIVIA_TEST_S3_SECRET_ACCESS_KEY;
const invitationSecret = 'secreto-sintetico-de-integracion-alivia-unicamente';
const origin = 'http://127.0.0.1:4191';
const password = 'Alivia-solo-pruebas-locales-2026';
const district = {
  countryCode: 'PE',
  departmentCode: '20',
  provinceCode: '2001',
  districtCode: '200104',
  catalogVersion: territoryRows('departments').version,
};
const pin: [number, number] = [-5.201467, -80.622789];
const water = 'agua';
const blanket = 'frazada';
const lotDate = new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10);

let system: Pool;
let pool: Pool;
let app: FastifyInstance;
let storage: ObjectStorage | undefined;
let database: string;

let admin: string;
let community: string;
let ngo: string;
let brigade: string;
let otherBrigade: string;
let otherCommunity: string;

let communityId: string;
let ngoId: string;
let brigadeId: string;
let otherBrigadeId: string;
let centerId: string;
let warehouseId: string;
let firstLot: string;
let otherLot: string;
let requestId: string;
let trackingCode: string;
let preparedId: string;
let dispatchId: string;
let receiptId: string;
let evidenceId: string;

before(async () => {
  assert(dbUrl, 'Configura ALIVIA_TEST_DATABASE_URL para ejecutar la integración PostgreSQL.');
  if ([storageEndpoint, bucket, key, secretKey].some(Boolean)) {
    assert(
      storageEndpoint && bucket && key && secretKey,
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
  if (storageEndpoint && bucket && key && secretKey)
    storage = objectStorage({
      endpoint: storageEndpoint,
      bucket,
      accessKeyId: key,
      secretAccessKey: secretKey,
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
    invitationSecret,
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

const cookieOf = (r: { headers: Record<string, unknown> }) =>
  String(r.headers['set-cookie']).split(';')[0];
const tokenOf = (cookie: string) => cookie.replace(/^alivia_session=/, '');

async function apiReq(
  method: 'GET' | 'POST',
  path: string,
  options: {
    cookie?: string;
    body?: object;
    key?: string;
    origin?: string;
    workspace?: string;
    expect?: number | null;
  } = {},
) {
  const res = await app.inject({
    method,
    url: '/api' + path,
    headers: {
      origin: options.origin ?? origin,
      ...(options.key ? { 'x-request-id': options.key } : {}),
      ...(options.workspace ? { 'x-workspace': options.workspace } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    ...(options.body ? { payload: options.body } : {}),
  });
  if (options.expect !== undefined && options.expect !== null)
    assert.equal(
      res.statusCode,
      options.expect,
      `${method} /api${path}: ${res.body.slice(0, 300)}`,
    );
  return res;
}

const get = (path: string, cookie?: string, expect = 200) =>
  apiReq('GET', path, { cookie, expect });
const post = (
  path: string,
  cookie: string | undefined,
  body: object,
  expect = 200,
  extra?: { origin?: string },
) => apiReq('POST', path, { cookie, body, expect, ...extra });

const action = (
  cookie: string,
  type: string,
  payload: Record<string, unknown>,
  expect: number | null = 200,
  opts: { key?: string; workspace?: string } = {},
) =>
  apiReq('POST', '/action', {
    cookie,
    body: { type, payload },
    key: opts.key ?? randomUUID(),
    workspace: opts.workspace,
    expect,
  });

async function signedIn(username: string, role: string) {
  const response = await post('/login', undefined, { username, password });
  assert.equal(response.json().user.role, role);
  assert.match(String(response.headers['set-cookie']), /HttpOnly/i);
  assert.match(String(response.headers['set-cookie']), /SameSite=Strict/i);
  return cookieOf(response);
}

async function createOrganization(role: 'COM' | 'ONG' | 'BRI', name: string, viaInvite = false) {
  let invitationToken: string | undefined;
  const inviteCmd =
    role === 'COM' ? 'INVITE_COMMUNITY' : role === 'ONG' ? 'INVITE_NGO' : 'INVITE_BRIGADE';
  const submitCmd =
    role === 'COM' ? 'SUBMIT_COMMUNITY' : role === 'ONG' ? 'SUBMIT_NGO' : 'SUBMIT_BRIGADE';
  const reviewCmd =
    role === 'COM' ? 'REVIEW_ADMISSION' : role === 'ONG' ? 'REVIEW_NGO' : 'REVIEW_BRIGADE';

  if (viaInvite) {
    const inv = await action(admin, inviteCmd, { username: name });
    invitationToken = inv.json().invitationToken as string;
    assert.ok(invitationToken);
    const preview = await post('/invitations/preview', undefined, { token: invitationToken });
    assert.equal(preview.json().accessType, role);
    const revoked = await action(admin, inviteCmd, { username: name + '_rev' });
    const revokeCmd =
      role === 'COM'
        ? 'REVOKE_INVITATION'
        : role === 'ONG'
          ? 'REVOKE_NGO_INVITATION'
          : 'REVOKE_RESPONDER_INVITATION';
    await action(admin, revokeCmd, { id: revoked.json().id });
  }

  const reg = await post('/register', undefined, {
    name: 'Persona ' + name,
    username: name,
    password,
    accessType: role,
    ...(invitationToken ? { invitationToken } : {}),
  });
  const cookie = cookieOf(reg);
  assert.equal(reg.json().user.role, 'PENDING');

  const submitRes = await action(cookie, submitCmd, {
    name: 'Entidad ' + name,
    contact: '999000111',
    administrativeArea: district,
    ...(role === 'COM'
      ? {
          position: pin,
          reference: 'Referencia de prueba en Castilla',
          locationConfirmed: true,
          zone: 'Castilla',
          population: 120,
        }
      : {}),
  });
  let orgId = submitRes.json().organizationId as string | undefined;
  if (!viaInvite) {
    const decision = await action(admin, reviewCmd, {
      id: submitRes.json().id,
      approve: true,
    });
    orgId = decision.json().organizationId as string;
  }
  assert.ok(orgId);
  return { cookie: await signedIn(name, role), id: orgId };
}

test('contratos, autenticación, roles, invitaciones y altas verificadas de Piura', async () => {
  assert.equal((await get('/live')).json().ok, true);
  assert.equal((await get('/health')).json().ok, true);
  assert.equal((await get('/territory/provinces?parent=20')).json().items.length, 8);
  assert.equal((await get('/territory/districts?parent=2001')).json().items.length, 10);
  assert.equal((await get('/territory/district/200104')).json().type, 'FeatureCollection');
  assert.equal((await get('/territory/search?q=castilla')).json().items[0].districtCode, '200104');
  assert.equal(
    (await get('/territory/locate?lat=-5.201467&lng=-80.622789')).json().area.districtCode,
    '200104',
  );

  await post(
    '/register',
    undefined,
    { name: 'Inválida', username: 'prueba_admin', password, accessType: 'ADMIN' },
    403,
  );
  await post('/login', undefined, { username: 'desconocido', password }, 401);
  await post('/login', undefined, { username: 'admin_integracion', password }, 403, {
    origin: 'https://example.invalid',
  });
  await get('/session', undefined, 401);

  admin = await signedIn('admin_integracion', 'ADMIN');
  assert.deepEqual(
    (await get('/diagnostics', admin)).json().migrations.map(({ name }: { name: string }) => name),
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
      '0011_retire_sqlite_legacy.sql',
      '0012_sequential_public_codes.sql',
      '0013_public_code_aliases.sql',
      '0014_national_territory.sql',
      '0015_national_scale.sql',
      '0016_notifications.sql',
    ],
  );
  await assert.rejects(
    transaction(pool, (db) =>
      bootstrapAdministrator(db, { name: 'Segunda', username: 'admin_repetido', password }),
    ),
    /provisionada/,
  );

  // Cobertura nacional (25 departamentos, 196 provincias, 1,890 distritos) y rechazo fuera del Perú
  const allDepts = await get('/territory/departments');
  assert.equal(allDepts.json().items.length, 25);
  const limaLocate = await post('/territory/locate', undefined, { lat: -12.0464, lng: -77.0428 });
  assert.equal(limaLocate.json().area?.departmentCode, '15');
  assert.equal(limaLocate.json().area?.districtCode, '150101');
  const cuscoLocate = await post('/territory/locate', undefined, { lat: -13.5167, lng: -71.9788 });
  assert.equal(cuscoLocate.json().area?.departmentCode, '08');
  const iquitosLocate = await post('/territory/locate', undefined, { lat: -3.7491, lng: -73.2538 });
  assert.equal(iquitosLocate.json().area?.departmentCode, '16');
  const cuscoGeom = await get('/territory/district/080101');
  assert.equal(cuscoGeom.statusCode, 200);
  assert.equal(cuscoGeom.json().type, 'FeatureCollection');
  const quitoLocate = await post('/territory/locate', undefined, { lat: -0.1807, lng: -78.4678 });
  assert.equal(quitoLocate.json().area, null);

  // Alta fuera del Perú o con UBIGEO inválido rechazada; alta nacional en Cusco aprobada
  const outsideReg = await post('/register', undefined, {
    name: 'Persona nacional',
    username: 'fuera_peru',
    password,
    accessType: 'COM',
  });
  const outside = cookieOf(outsideReg);
  await action(
    outside,
    'SUBMIT_COMMUNITY',
    {
      name: 'UBIGEO inválido',
      administrativeArea: {
        ...district,
        departmentCode: '99',
        provinceCode: '9901',
        districtCode: '990101',
      },
      position: [-12.0464, -77.0428],
      reference: 'Código inexistente',
      locationConfirmed: true,
    },
    422,
  );
  await action(
    outside,
    'SUBMIT_COMMUNITY',
    {
      name: 'Ubicación fuera de Perú',
      administrativeArea: {
        ...district,
        departmentCode: '15',
        provinceCode: '1501',
        districtCode: '150101',
      },
      position: [-0.1807, -78.4678],
      reference: 'Quito',
      locationConfirmed: true,
    },
    422,
  );
  // Punto en otro departamento lejano (Cusco seleccionado con pin en Lima) rechazado con 422
  const farDeptRes = await action(
    outside,
    'SUBMIT_COMMUNITY',
    {
      name: 'Comunidad incoherente',
      administrativeArea: {
        ...district,
        departmentCode: '08',
        provinceCode: '0801',
        districtCode: '080101',
      },
      position: [-12.0464, -77.0428],
      reference: 'Centro de Lima',
      locationConfirmed: true,
    },
    422,
  );
  assert.match(farDeptRes.json().error ?? '', /demasiado lejos/i);
  const cuscoAdm = await action(outside, 'SUBMIT_COMMUNITY', {
    name: 'Comunidad San Blas',
    administrativeArea: {
      ...district,
      departmentCode: '08',
      provinceCode: '0801',
      districtCode: '080101',
    },
    position: [-13.5167, -71.9788],
    reference: 'Plaza Cusco',
    locationConfirmed: true,
  });
  assert.equal(cuscoAdm.statusCode, 200);
  const cuscoApproved = await action(admin, 'REVIEW_ADMISSION', {
    id: cuscoAdm.json().id,
    approve: true,
  });
  assert.equal(cuscoApproved.statusCode, 200);
  const cuscoWs = await get('/workspace?screen=/comuna/dashboard', outside);
  const cuscoOrg = cuscoWs
    .json()
    .communes.find((c: { id: string }) => c.id === cuscoApproved.json().organizationId);
  assert.equal(cuscoOrg?.administrativeArea?.departmentCode, '08');
  assert.equal(cuscoOrg?.administrativeArea?.departmentName, 'CUSCO');
  assert.equal(cuscoOrg?.administrativeArea?.pointWithinReference, true);
  // Centro comunal de Cusco en otro departamento (Lima) rechazado con 422
  await action(
    outside,
    'SAVE_CENTER',
    {
      name: 'Centro lejano',
      function: 'Recepción',
      position: [-12.0464, -77.0428],
      reference: 'Lima',
      locationConfirmed: true,
    },
    422,
  );

  // Rechazo de solicitud de alta y reenvío
  const rejectedUser = cookieOf(
    await post('/register', undefined, {
      name: 'Rechazada',
      username: 'com_rechazada',
      password,
      accessType: 'COM',
    }),
  );
  const rejAdm = await action(rejectedUser, 'SUBMIT_COMMUNITY', {
    name: 'Comunidad temporal',
    administrativeArea: district,
    position: pin,
    reference: 'Referencia Castilla',
    locationConfirmed: true,
  });
  await action(admin, 'REVIEW_ADMISSION', {
    id: rejAdm.json().id,
    approve: false,
    reason: 'Falta verificación',
  });

  ({ cookie: community, id: communityId } = await createOrganization('COM', 'com_catacaos'));
  ({ cookie: otherCommunity } = await createOrganization('COM', 'com_externa'));
  ({ cookie: ngo, id: ngoId } = await createOrganization('ONG', 'ong_piura', true));
  ({ cookie: brigade, id: brigadeId } = await createOrganization('BRI', 'bri_norte'));
  ({ cookie: otherBrigade, id: otherBrigadeId } = await createOrganization('BRI', 'bri_sur', true));

  // Centros y almacenes + actualización de perfil de organización
  const centerRes = await action(community, 'SAVE_CENTER', {
    name: 'Local comunal',
    function: 'Recepción',
    position: pin,
    reference: 'Frente a plaza',
    locationConfirmed: true,
  });
  centerId = centerRes.json().id as string;
  await action(community, 'SAVE_CENTER', {
    id: centerId,
    version: 1,
    active: true,
    name: 'Local comunal actualizado',
    function: 'Distribución',
    position: pin,
    reference: 'Frente a plaza central',
    locationConfirmed: true,
  });

  const whRes = await action(ngo, 'SAVE_WAREHOUSE', {
    name: 'Almacén Piura',
    position: pin,
    reference: 'Zona industrial',
    locationConfirmed: true,
  });
  warehouseId = whRes.json().id as string;
  await action(ngo, 'UPDATE_NGO', {
    version: 1,
    name: 'Entidad ong_piura actualizada',
    contact: '999888777',
    administrativeArea: district,
  });

  // Miembros, permisos, multi-contexto, sucesión y gestión de cuentas
  const memberInv = await action(ngo, 'INVITE_NGO_MEMBER', {
    username: 'miembro_compartido',
    permissions: ['inventory'],
  });
  const memberReg = await post('/register', undefined, {
    name: 'Miembro compartido',
    username: 'miembro_compartido',
    password,
    accessType: 'ONG',
    invitationToken: memberInv.json().invitationToken,
  });
  let memberCookie = cookieOf(memberReg);
  const comMemberInv = await action(community, 'INVITE_MEMBER', {
    username: 'miembro_compartido',
    permissions: ['requests'],
  });
  await action(memberCookie, 'ACCEPT_INVITATION', {
    token: comMemberInv.json().invitationToken,
  });
  memberCookie = await signedIn('miembro_compartido', 'ONG');
  await action(memberCookie, 'SET_PRIMARY_ROLE', { accessType: 'COM' });
  await action(memberCookie, 'SWITCH_COMMUNITY', { communeId: communityId });
  assert.equal((await get('/session', memberCookie)).json().user.role, 'COM');
  await action(memberCookie, 'SWITCH_NGO', { ngoId });
  assert.equal((await get('/session', memberCookie)).json().user.role, 'ONG');

  // Actualizar permisos de miembro y transferir responsable (sucesión)
  const ngoWs = (await get('/workspace?screen=%2Fong%2Fequipo', ngo)).json();
  const memberRow = ngoWs.ngoTeam.find(
    (m: { person?: { username: string } }) => m.person?.username === 'miembro_compartido',
  );
  assert.ok(memberRow);
  await action(ngo, 'UPDATE_NGO_MEMBER', {
    id: memberRow.id,
    version: memberRow.version,
    permissions: ['contributions', 'inventory'],
    active: true,
  });
  const comWs = (await get('/workspace?screen=%2Fcomuna%2Fequipo', community)).json();
  const comMember = comWs.team.find(
    (m: { person?: { username: string } }) => m.person?.username === 'miembro_compartido',
  );
  assert.ok(comMember);
  await action(admin, 'TRANSFER_REPRESENTATIVE', {
    communeId: communityId,
    membershipId: comMember.id,
    version: 1,
    reason: 'Relevo programado',
  });
  // Devolver representación a la cuenta original para el resto del flujo
  const origComMember = comWs.team.find(
    (m: { person?: { username: string } }) => m.person?.username === 'com_catacaos',
  );
  await action(admin, 'TRANSFER_REPRESENTATIVE', {
    communeId: communityId,
    membershipId: origComMember.id,
    version: 2,
    reason: 'Retorno de representación',
  });
  community = await signedIn('com_catacaos', 'COM');

  // Reapertura de invitación de sucesión por ADMIN
  const adminActor = await readSession(pool, tokenOf(admin));
  const succInv = await action(admin, 'INVITE_REPRESENTATIVE', {
    communeId: communityId,
    username: 'miembro_compartido',
    reason: 'Respaldo institucional',
  });
  const reopened = await reopenInvitation(pool, adminActor, succInv.json().id, invitationSecret);
  assert.ok(reopened.token);
  await action(admin, 'REVOKE_INVITATION', { id: succInv.json().id });

  // Revocar sesiones y logout
  const tempCookie = await signedIn('miembro_compartido', 'COM');
  await post('/sessions/revoke', tempCookie, {});
  await get('/session', tempCookie, 401);
  const temp2 = await signedIn('miembro_compartido', 'COM');
  await post('/logout', temp2, {});
  await get('/session', temp2, 401);
});

test('prioridad, reserva concurrente, lotes y idempotencia sobre PostgreSQL real', async () => {
  const highReq = await action(community, 'CREATE_REQUEST', {
    centerId,
    destinationVersion: 2,
    destinationConfirmed: true,
    population: 120,
    situation: 'Falta agua potable',
    justification: 'Prioridad alta',
    lines: [{ productId: water, quantity: 80 }],
  });
  requestId = highReq.json().id as string;
  trackingCode = highReq.json().code as string;

  // Duplicado reciente exige duplicateReason
  await action(
    community,
    'CREATE_REQUEST',
    {
      centerId,
      destinationVersion: 2,
      destinationConfirmed: true,
      population: 50,
      situation: 'Otra necesidad agua',
      justification: 'Sin motivo duplicado',
      lines: [{ productId: water, quantity: 10 }],
    },
    409,
  );
  const secondReq = await action(community, 'CREATE_REQUEST', {
    centerId,
    destinationVersion: 2,
    destinationConfirmed: true,
    population: 50,
    situation: 'Frazadas para albergue',
    justification: 'Abrigo',
    lines: [{ productId: blanket, quantity: 30 }],
  });
  await action(community, 'AMEND_REQUEST', {
    id: requestId,
    version: 1,
    population: 140,
    situation: 'Falta agua potable urgente',
    justification: 'Actualización comunitaria',
    reason: 'Nuevo padrón',
    lines: [{ productId: water, quantity: 90 }],
  });
  assert.ok(secondReq.json().id);

  // Lotes, topes, ajuste de inventario, reserva concurrente e idempotencia
  await action(ngo, 'SET_CAP', {
    productId: water,
    cap: 85,
    reason: 'Tope operativo',
  });
  const lot1 = await action(ngo, 'ADD_STOCK', {
    warehouseId,
    productId: water,
    quantity: 100,
    batch: 'AG-01',
    expiry: lotDate,
  });
  firstLot = lot1.json().id as string;
  const lot2 = await action(ngo, 'ADD_STOCK', {
    warehouseId,
    productId: water,
    quantity: 30,
    batch: 'AG-02',
    expiry: lotDate,
  });
  otherLot = lot2.json().id as string;
  await action(ngo, 'ADJUST_STOCK', {
    id: otherLot,
    version: 1,
    delta: -5,
    condition: 'APTO',
    reason: 'Conteo físico',
  });

  // Excede tope (85) -> 422/409
  await action(
    ngo,
    'COMMIT_SUPPORT',
    {
      id: requestId,
      version: 2,
      warehouseId,
      lines: [{ productId: water, quantity: 90 }],
    },
    409,
  );

  // Idempotencia con X-Request-ID y conflicto de payload distinto
  const idemKey = randomUUID();
  const commitBody = {
    id: requestId,
    version: 2,
    warehouseId,
    lines: [{ productId: water, quantity: 80 }],
  };
  const c1 = await action(ngo, 'COMMIT_SUPPORT', commitBody, 200, { key: idemKey });
  const c2 = await action(ngo, 'COMMIT_SUPPORT', commitBody, 200, { key: idemKey });
  assert.deepEqual(c1.json(), c2.json());
  await action(
    ngo,
    'COMMIT_SUPPORT',
    { ...commitBody, lines: [{ productId: water, quantity: 10 }] },
    409,
    { key: idemKey },
  );
  const cmdSaved = await get(`/commands/${idemKey}`, ngo);
  assert.equal(cmdSaved.json().result.id, c1.json().id);

  // Carrera concurrente sobre saldo restante (ampliar tope a 95; quedan 10 unidades por comprometer)
  await action(ngo, 'SET_CAP', {
    productId: water,
    cap: 95,
    reason: 'Ampliación de tope',
  });
  const raceAttempts = await Promise.all([
    action(
      ngo,
      'COMMIT_SUPPORT',
      { id: requestId, version: 2, warehouseId, lines: [{ productId: water, quantity: 10 }] },
      null,
    ),
    action(
      ngo,
      'COMMIT_SUPPORT',
      { id: requestId, version: 2, warehouseId, lines: [{ productId: water, quantity: 10 }] },
      null,
    ),
  ]);
  assert.deepEqual(raceAttempts.map((r) => r.statusCode).sort(), [200, 409]);
  const winnerAssign = raceAttempts.find((r) => r.statusCode === 200)!.json().id as string;
  // Liberar el segundo aporte para probar RESOLVE_RESERVATION (RELEASE) y sustitución
  await action(ngo, 'RESOLVE_RESERVATION', {
    id: winnerAssign,
    version: 1,
    mode: 'RELEASE',
    reason: 'Liberación controlada',
  });

  preparedId = c1.json().id as string;
  // Marcar lote en cuarentena y devolver a apto antes de preparar
  const lotVer = (
    await pool.query<{ version: number }>('SELECT version FROM logistics.lots WHERE id=$1', [
      firstLot,
    ])
  ).rows[0].version;
  const marked = await action(ngo, 'MARK_LOT', {
    id: firstLot,
    version: lotVer,
    physical: 100,
    condition: 'CUARENTENA',
    reason: 'Inspección preventiva',
  });
  await action(ngo, 'MARK_LOT', {
    id: firstLot,
    version: marked.json().version,
    physical: 100,
    condition: 'APTO',
    reason: 'Aprobado tras inspección',
  });
  await action(ngo, 'PREPARE_DELIVERY', { id: preparedId, version: 1, confirmed: true });

  // Carrera concurrente entre 2 brigadas al asumir el mismo traslado
  const claims = await Promise.all([
    action(
      brigade,
      'CLAIM_DELIVERY',
      { id: preparedId, version: 2, capacityConfirmed: true },
      null,
    ),
    action(
      otherBrigade,
      'CLAIM_DELIVERY',
      { id: preparedId, version: 2, capacityConfirmed: true },
      null,
    ),
  ]);
  assert.deepEqual(claims.map((r) => r.statusCode).sort(), [200, 409]);
  const wonByFirst = claims[0].statusCode === 200;
  if (!wonByFirst) {
    [brigade, otherBrigade] = [otherBrigade, brigade];
    [brigadeId, otherBrigadeId] = [otherBrigadeId, brigadeId];
  }
  dispatchId = (wonByFirst ? claims[0] : claims[1]).json().id as string;
});

test('custodia, recepción parcial y final, reposición, comprobantes y evidencias', async () => {
  await action(brigade, 'VERIFY_ROUTE', {
    id: dispatchId,
    version: 1,
    available: true,
    source: 'Campo',
    location: 'Origen Piura',
  });
  await action(brigade, 'WITHDRAW', {
    id: dispatchId,
    version: 2,
    complete: false,
    lines: [{ productId: water, quantity: 70 }],
    reason: 'Capacidad de unidad',
  });
  await action(brigade, 'DISPATCH_INCIDENT', {
    id: dispatchId,
    version: 3,
    kind: 'RUTA_BLOQUEADA',
    location: 'Km 12',
    reason: 'Desvío por lluvia',
  });
  await action(brigade, 'VERIFY_ROUTE', {
    id: dispatchId,
    version: 4,
    available: true,
    source: 'Campo',
    location: 'Desvío habilitado',
  });
  await action(brigade, 'RESUME_DISPATCH', {
    id: dispatchId,
    version: 5,
    location: 'Desvío habilitado',
    reason: 'Tránsito restablecido',
  });
  await action(brigade, 'OFFER_HANDOFF', {
    id: dispatchId,
    version: 6,
    brigadeId: otherBrigadeId,
    location: 'Punto de relevo',
    reason: 'Relevo nocturno',
  });
  await action(otherBrigade, 'ACCEPT_HANDOFF', {
    id: dispatchId,
    version: 7,
    location: 'Punto de relevo',
    reason: 'Custodia recibida',
  });
  await action(otherBrigade, 'ARRIVE', {
    id: dispatchId,
    version: 8,
    location: 'Local comunal',
  });

  // Recepción parcial + pérdida + devolución + aceptación de devolución
  const partial = await action(community, 'RECEIVE', {
    id: dispatchId,
    version: 0,
    final: false,
    observation: 'Primer conteo',
    lines: [{ productId: water, conforming: 20, damaged: 0, wrong: 0, missing: 0 }],
  });
  receiptId = partial.json().receiptId as string;

  await action(ngo, 'RESOLVE_LOSS', {
    id: dispatchId,
    version: 10,
    lines: [{ productId: water, quantity: 2 }],
    reason: 'Merma en camino',
    location: 'Tramo final',
  });
  await action(otherBrigade, 'REQUEST_RETURN', {
    id: dispatchId,
    version: 11,
    lines: [{ productId: water, quantity: 3 }],
    reason: 'Sobrante en mal estado',
    location: 'Almacén Piura',
  });
  await action(ngo, 'ACCEPT_RETURN', {
    id: dispatchId,
    version: 12,
    reason: 'Retorno verificado',
  });

  // Evidencia (con almacenamiento S3/R2 real si está configurado, o 503 controlado si no)
  const sample = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=',
    'base64',
  );
  const comActor = await readSession(pool, tokenOf(community));
  const otherComActor = await readSession(pool, tokenOf(otherCommunity));
  const ngoActor = await readSession(pool, tokenOf(ngo));

  if (storage) {
    const uploadMeta = {
      name: 'comprobante.png',
      mimeType: 'image/png' as const,
      size: sample.length,
      sha256: createHash('sha256').update(sample).digest('hex'),
    };
    const reserved = await transaction(pool, (db) =>
      reserveUpload(db, comActor, dispatchId, uploadMeta, storage),
    );
    evidenceId = reserved.id;
    const signed = await signedUpload(pool, comActor, evidenceId, storage);
    const uploadUrl = new URL(signed.url);
    assert.equal(uploadUrl.origin, new URL(storageEndpoint!).origin);

    const preflight = await fetch(uploadUrl, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert(preflight.ok, `CORS rechazado: HTTP ${preflight.status}`);
    await assert.rejects(
      () => signedUpload(pool, otherComActor, evidenceId, storage),
      /no disponible|404/i,
    );

    const corrupt = Buffer.from(sample);
    corrupt[corrupt.length - 1] ^= 1;
    const badPut = await fetch(signed.url, {
      method: 'PUT',
      body: corrupt,
      headers: signed.headers,
    });
    assert(badPut.ok);
    await assert.rejects(
      () => confirmEvidenceUploads(pool, comActor, dispatchId, [evidenceId], storage),
      /coincide|422/i,
    );

    const goodPut = await fetch(signed.url, {
      method: 'PUT',
      body: sample,
      headers: signed.headers,
    });
    assert(goodPut.ok);
    await confirmEvidenceUploads(pool, comActor, dispatchId, [evidenceId], storage);

    await action(community, 'RECEIVE', {
      id: dispatchId,
      version: 1,
      final: true,
      observation: 'Recepción final con observaciones',
      evidence: {
        name: 'comprobante.png',
        data: `data:image/png;base64,${sample.toString('base64')}`,
      },
      lines: [
        {
          productId: water,
          conforming: 43,
          damaged: 1,
          wrong: 0,
          missing: 1,
          reason: 'Diferencias verificadas',
        },
      ],
    });

    const linked = await pool.query<{ id: string }>(
      'SELECT id FROM logistics.evidence_files WHERE dispatch_id=$1 AND receipt_id IS NOT NULL ORDER BY created_at DESC LIMIT 1',
      [dispatchId],
    );
    const linkedId = linked.rows[0]?.id;
    assert.ok(linkedId);
    await assert.rejects(() => signedDownload(pool, otherComActor, linkedId, storage));
    const dl = await signedDownload(pool, ngoActor, linkedId, storage);
    assert.equal(new URL(dl.url).origin, new URL(storageEndpoint!).origin);
    const downloaded = await fetch(dl.url);
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), sample);

    const unsigned = new URL(dl.url);
    unsigned.search = '';
    const denied = await fetch(unsigned);
    assert.equal(denied.ok, false);

    // Ruta HTTP /api/receipts/:id/evidence redirige a descarga firmada
    const evRedirect = await get(`/receipts/${dispatchId}/evidence`, ngo, 302);
    assert.equal(
      new URL(String(evRedirect.headers.location)).origin,
      new URL(storageEndpoint!).origin,
    );
    await get(`/receipts/${dispatchId}/evidence`, otherCommunity, 404);
  } else {
    await action(
      community,
      'RECEIVE',
      {
        id: dispatchId,
        version: 1,
        final: true,
        observation: 'Sin R2 configurado',
        evidence: {
          name: 'comprobante.png',
          data: `data:image/png;base64,${sample.toString('base64')}`,
        },
        lines: [
          { productId: water, conforming: 43, damaged: 1, wrong: 0, missing: 1, reason: 'Obs' },
        ],
      },
      503,
    );
    await action(community, 'RECEIVE', {
      id: dispatchId,
      version: 1,
      final: true,
      observation: 'Recepción final con observaciones',
      lines: [
        {
          productId: water,
          conforming: 43,
          damaged: 1,
          wrong: 0,
          missing: 1,
          reason: 'Diferencias verificadas',
        },
      ],
    });
  }

  // Doble confirmación final rechazada + reposición autorizada
  await action(
    community,
    'RECEIVE',
    {
      id: dispatchId,
      version: 2,
      final: true,
      lines: [{ productId: water, conforming: 0, damaged: 0, wrong: 0, missing: 0 }],
    },
    409,
  );
  await action(community, 'AUTHORIZE_REPLACEMENT', {
    id: receiptId,
    version: 2,
    reason: 'Reponer 2 unidades faltantes/dañadas',
  });

  // Comprobantes PDF y Excel solo para comunidad destinataria
  await get(`/receipts/${dispatchId}/acta.pdf`, ngo, 403);
  const pdfRes = await get(`/receipts/${dispatchId}/acta.pdf`, community, 200);
  assert.equal(pdfRes.rawPayload.subarray(0, 5).toString(), '%PDF-');
  const xlsxRes = await get(`/receipts/${dispatchId}/manifest.xlsx`, community, 200);
  assert.equal(xlsxRes.rawPayload.subarray(0, 2).toString(), 'PK');

  // Transparencia pública sin fuga de datos privados
  const tracking = (await get(`/public/track/${trackingCode}`)).json();
  assert.equal(tracking.items[0].confirmed, 63);
  assert.ok(!JSON.stringify(tracking).includes('Referencia de prueba'));
  assert.ok(!JSON.stringify(tracking).includes(communityId));
  assert.equal((await get('/public/transactions?pageSize=2')).json().items.length, 2);
});
