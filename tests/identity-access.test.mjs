import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { cleanUsernameState } from '../apps/api/src/clean-start.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import {
  activateAdministrator,
  findInvitation,
  registerIdentity,
} from '../apps/api/src/communities.mjs';
import { execute, view } from '../apps/api/src/model.mjs';
import { aliasFor, publicIdentity, selectLoginContext } from '../apps/api/src/identity-access.mjs';
import {
  administrativeList,
  administrativeMetadata,
  districtGeometry,
  resolveAdministrativeArea,
} from '../apps/api/src/administrative-territory.mjs';

const password = 'Cuenta-sintetica-por-usuario-2026!';
const area = {
  countryCode: 'PE',
  departmentCode: '20',
  provinceCode: '2001',
  districtCode: '200104',
  catalogVersion: administrativeMetadata.version,
};
const profile = {
  name: 'Comunidad sintética',
  zone: '',
  population: null,
  position: [-5.2, -80.61],
  reference: 'Punto sintético de prueba',
  locationConfirmed: true,
  administrativeArea: area,
};

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-identity-')),
    { state, token } = cleanUsernameState('super_admin');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const store = openStore(dir, { allowCreate: false });
  const admin = store.enroll((d) =>
    activateAdministrator(d, { token, name: 'Admin sintético', password }),
  ).user.id;
  const person = (username, accessType = 'COM', invitationToken) =>
    store.enroll((d) =>
      registerIdentity(d, {
        name: 'Persona sintética',
        username,
        accessType,
        password,
        ...(invitationToken ? { invitationToken } : {}),
      }),
    ).user.id;
  const run = (userId, type, body) =>
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.id === userId),
        type,
        body,
      ),
    );
  const screen = (userId) => view(store.queryScope(store.user(userId)), store.user(userId));
  return { dir, store, admin, person, run, screen };
}

test('usuario y tipo identifican personas distintas, normalizan mayúsculas y reservan duplicados en SQLite', () => {
  const f = fixture();
  try {
    const community = f.person(' Pepe ', 'COM'),
      ngo = f.person('pepe', 'ONG');
    assert.notEqual(community, ngo);
    assert.equal(f.screen(community).user.username, 'pepe');
    const before = f.store.read();
    assert.throws(
      () => f.person('PePe', 'COM'),
      (e) => e.status === 409,
    );
    for (const name of ['xy', 'dos palabras', 'josé', 'a'.repeat(33)])
      assert.throws(
        () => f.person(name),
        (e) => e.status === 422,
      );
    assert.throws(
      () => f.person('administrador', 'ADMIN'),
      (e) => e.status === 403,
    );
    assert.deepEqual(f.store.read(), before);
    const sameName = f.person('otra_persona', 'COM');
    assert.equal(f.store.user(sameName).name, f.store.user(community).name);
    assert.ok(f.store.accounts().every((c) => c.email === null));
    const db = new DatabaseSync(join(f.dir, 'state.sqlite'));
    const alias = before.loginAliases.find((a) => a.userId === community);
    assert.throws(
      () =>
        db
          .prepare('INSERT INTO loginAliases(id,ordinal,data) VALUES(?,?,?)')
          .run('duplicate', 99, JSON.stringify({ ...alias, id: 'duplicate', userId: ngo })),
      /UNIQUE/,
    );
    db.close();
  } finally {
    f.store.close();
  }
});

test('invitación reserva un usuario, respeta destinatario, caducidad y evita unir personas por nombre', () => {
  const f = fixture();
  try {
    const invite = f.run(f.admin, 'INVITE_COMMUNITY', { username: 'invitada' });
    assert.throws(
      () => f.person('invitada', 'COM'),
      (e) => e.status === 409,
    );
    assert.throws(
      () => f.person('otra', 'COM', invite.invitationToken),
      (e) => e.status === 403,
    );
    assert.throws(
      () => f.run(f.admin, 'INVITE_COMMUNITY', { username: 'invitada' }),
      (e) => e.status === 409,
    );
    const invited = f.person('INVITADA', 'COM', invite.invitationToken);
    assert.equal(f.screen(invited).admissions[0].state, 'INVITED');
    assert.throws(
      () => f.run(invited, 'ACCEPT_INVITATION', { token: invite.invitationToken }),
      (e) => e.status === 410,
    );
    f.run(invited, 'SUBMIT_COMMUNITY', { ...profile, administrativeArea: piuraArea });
    const existing = f.person('existente', 'COM'),
      other = f.person('existente', 'ONG');
    const bound = f.run(f.admin, 'INVITE_COMMUNITY', { username: 'existente' });
    assert.equal(findInvitation(f.store.read(), bound.invitationToken).targetUserId, existing);
    assert.throws(
      () => f.run(other, 'ACCEPT_INVITATION', { token: bound.invitationToken }),
      (e) => e.status === 403,
    );
    f.run(existing, 'ACCEPT_INVITATION', { token: bound.invitationToken });
    const expired = f.run(f.admin, 'INVITE_NGO', { username: 'vencida' });
    f.store.update((d) => {
      d.ngoInvitations.find((i) => i.id === expired.id).expiresAt = '2000-01-01T00:00:00Z';
    });
    assert.throws(
      () => f.person('vencida', 'ONG', expired.invitationToken),
      (e) => e.status === 410,
    );
  } finally {
    f.store.close();
  }
});

test('varios accesos conservan identidad y contraseña sin conceder permisos operativos', () => {
  const f = fixture();
  try {
    const person = f.person('personal'),
      originalCredential = f.store.credential(person);
    assert.throws(
      () => f.run(person, 'ADD_LOGIN_ACCESS', { accessType: 'ADMIN', username: 'super_extra' }),
      (e) => e.status === 403,
    );
    assert.throws(
      () =>
        f.run(person, 'SUBMIT_NGO', {
          administrativeArea: piuraArea,
          name: 'ONG sintética',
          zone: 'Localidad de prueba',
          contact: '+51912345678',
        }),
      (e) => e.status === 409,
    );
    f.run(person, 'ADD_LOGIN_ACCESS', { accessType: 'ONG', username: 'personal_ong' });
    assert.equal(f.store.user(person).role, 'PENDING');
    f.store.update((d) =>
      selectLoginContext(
        d,
        d.users.find((u) => u.id === person),
        'ONG',
      ),
    );
    assert.equal(f.screen(person).user.accessType, 'ONG');
    const requested = f.run(person, 'SUBMIT_NGO', {
      administrativeArea: piuraArea,
      name: 'ONG sintética',
      zone: 'Localidad de prueba',
      contact: '+51912345678',
    });
    f.run(f.admin, 'REVIEW_NGO', { id: requested.id, approve: true });
    assert.equal(f.screen(person).user.role, 'ONG');
    assert.deepEqual(f.store.credential(person), originalCredential);
    assert.equal(f.screen(person).loginAccesses.length, 2);
    assert.equal(publicIdentity(f.store.read(), f.store.user(person), 'COM').username, 'personal');
    assert.equal(
      publicIdentity(f.store.read(), f.store.user(person), 'ONG').username,
      'personal_ong',
    );
    assert.equal(
      aliasFor(f.store.read(), 'COM', 'personal').userId,
      aliasFor(f.store.read(), 'ONG', 'personal_ong').userId,
    );
  } finally {
    f.store.close();
  }
});

test('baja lógica conserva usuario e historia, revoca sesiones y bloquea al responsable hasta su relevo', () => {
  const f = fixture();
  try {
    const owner = f.person('representante'),
      submitted = f.run(owner, 'SUBMIT_COMMUNITY', { ...profile, administrativeArea: piuraArea });
    f.run(f.admin, 'REVIEW_ADMISSION', { id: submitted.id, approve: true });
    assert.throws(
      () =>
        f.run(f.admin, 'SET_ACCOUNT_STATE', {
          id: owner,
          version: 1,
          state: 'DELETED',
          reason: 'Prueba de protección',
        }),
      (e) => e.status === 409,
    );
    assert.throws(
      () =>
        f.run(f.admin, 'SET_ACCOUNT_STATE', {
          id: f.admin,
          version: 1,
          state: 'SUSPENDED',
          reason: 'Prueba de protección',
        }),
      (e) => [403, 409].includes(e.status),
    );
    const member = f.person('integrante');
    const invite = f.run(owner, 'INVITE_MEMBER', {
      username: 'integrante',
      permissions: ['requests'],
    });
    f.run(member, 'ACCEPT_INVITATION', { token: invite.invitationToken });
    const request = f.run(member, 'CREATE_REQUEST', {
      emergencyId: null,
      population: 1,
      situation: 'Caso sintético',
      justification: 'Validación de autoría',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'frazada', quantity: 1 }],
    });
    assert.throws(
      () =>
        f.run(member, 'SET_ACCOUNT_STATE', {
          id: owner,
          version: 1,
          state: 'DELETED',
          reason: 'Intento no autorizado',
        }),
      (e) => e.status === 403,
    );
    f.run(f.admin, 'SET_ACCOUNT_STATE', {
      id: member,
      version: 1,
      state: 'DELETED',
      reason: 'Baja sintética autorizada',
    });
    assert.equal(f.store.user(member).active, false);
    assert.ok(f.store.user(member).deletedAt);
    assert.ok(f.store.user(member).authVersion > 0);
    assert.equal(f.store.read().requests.find((r) => r.id === request.id).submittedBy.id, member);
    assert.throws(
      () => f.person('integrante'),
      (e) => e.status === 409,
    );
    assert.throws(
      () => f.run(member, 'CREATE_REQUEST', {}),
      (e) => e.status === 401,
    );
    f.run(f.admin, 'SET_ACCOUNT_STATE', {
      id: member,
      version: 2,
      state: 'ACTIVE',
      reason: 'Restauración de la misma persona',
    });
    assert.equal(f.store.user(member).id, member);
    assert.equal(f.screen(member).user.username, 'integrante');
  } finally {
    f.store.close();
  }
});

test('catálogo INEI conserva códigos nacionales y la geometría incluida de Piura', () => {
  const catalog = JSON.parse(
    readFileSync(new URL('../apps/api/src/data/peru/catalog.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(catalog.metadata.counts, { departments: 25, provinces: 196, districts: 1890 });
  assert.equal(new Set(catalog.districts.map((d) => d.code)).size, 1890);
  for (const row of catalog.districts) {
    assert.match(row.code, /^\d{6}$/);
    assert.equal(row.code.slice(0, 4), row.provinceCode);
    assert.equal(row.code.slice(0, 2), row.departmentCode);
  }
  const piura = catalog.metadata.geometryFiles.find((file) => file.file === 'districts-20.json.gz');
  assert.ok(piura, 'El catálogo incluye el manifiesto de la geometría de Piura');
  const buffer = readFileSync(new URL('../apps/api/src/data/peru/' + piura.file, import.meta.url));
  assert.equal(createHash('sha256').update(buffer).digest('hex'), piura.sha256);
  assert.equal(Object.keys(JSON.parse(gunzipSync(buffer))).length, piura.districts);
  assert.throws(
    () => districtGeometry('150101'),
    (e) => e.status === 404,
  );
  const district = districtGeometry('200104');
  assert.equal(district.features[0].properties.name, 'CASTILLA');
  assert.equal(
    administrativeList('districts', '2001').items.some((d) => d.code === '200104'),
    true,
  );
  assert.throws(
    () => districtGeometry('../../unknown'),
    (e) => e.status === 404,
  );
});

test('territorio valida padres y versión, permite localidad desconocida y distingue referencia de punto declarado', () => {
  const f = fixture();
  try {
    const person = f.person('territorio');
    const before = f.store.read();
    for (const administrativeArea of [
      undefined,
      { ...area, countryCode: 'XX' },
      { ...area, provinceCode: '1501' },
      { ...area, districtName: 'Inventado' },
    ])
      assert.throws(
        () => f.run(person, 'SUBMIT_COMMUNITY', { ...profile, administrativeArea }),
        (e) => e.status === 422,
      );
    assert.throws(
      () =>
        f.run(person, 'SUBMIT_COMMUNITY', {
          ...profile,
          administrativeArea: { ...area, catalogVersion: 'anterior' },
        }),
      (e) => e.status === 409,
    );
    assert.deepEqual(f.store.read(), before);
    const admitted = f.run(person, 'SUBMIT_COMMUNITY', {
      ...profile,
      administrativeArea: piuraArea,
    });
    f.run(f.admin, 'REVIEW_ADMISSION', { id: admitted.id, approve: true });
    const commune = f.screen(person).communes[0];
    assert.equal(commune.locality, '');
    assert.equal(commune.zone, 'CASTILLA');
    assert.equal(commune.population, null);
    assert.equal(commune.administrativeArea.pointWithinReference, true);
    const outside = resolveAdministrativeArea(area, [-12.04, -77.03]);
    assert.equal(outside.pointWithinReference, false);
    const center = f.run(person, 'SAVE_CENTER', {
      name: 'Centro sintético',
      function: 'Recepción',
      position: [-5.2, -80.61],
      reference: 'Ubicación sintética',
      locationConfirmed: true,
    });
    assert.equal(
      f.screen(person).centers.find((c) => c.id === center.id).administrativeArea.districtCode,
      '200104',
    );
    const request = f.run(person, 'CREATE_REQUEST', {
      emergencyId: null,
      population: 1,
      situation: 'Caso sintético',
      justification: 'Validación territorial',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'frazada', quantity: 1 }],
    });
    const destination = structuredClone(
      f.store.read().requests.find((r) => r.id === request.id).destination,
    );
    f.run(person, 'UPDATE_COMMUNITY', {
      ...profile,
      version: 1,
      administrativeArea: { ...area, districtCode: '200101' },
      position: [-5.19, -80.64],
    });
    assert.deepEqual(
      f.store.read().requests.find((r) => r.id === request.id).destination,
      destination,
    );
  } finally {
    f.store.close();
  }
});

test('esquema 4 migra a 5 preservando filas y credenciales, y respalda antes de migrar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-schema4-'));
  // Reconstruct schema 4 constraints, including both mandatory email columns.
  const { state, token } = cleanUsernameState('admin_migration');
  delete state.identityAccessVersion;
  delete state.administrativeAccessVersion;
  state.users = state.users.map(
    ({ identityVersion, identityType, accountState, accountVersion, ...u }) => ({
      ...u,
      email: 'migration@example.test',
    }),
  );
  state.loginAliases = [];
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  let store = openStore(dir);
  store.enroll((d) => activateAdministrator(d, { token, name: 'Migración sintética', password }));
  const before = store.read(),
    credentials = store.accounts();
  store.close();
  const raw = new DatabaseSync(join(dir, 'state.sqlite'));
  raw.exec(
    'PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE; DROP TABLE responderInvitations; DROP TABLE brigadeAdmissions; DROP TABLE brigadeMemberships; DROP TABLE supervisionAccesses; DROP TABLE loginAliases;',
  );
  const schema = readFileSync(new URL('../apps/api/src/schema.sql', import.meta.url), 'utf8');
  for (const table of ['users', 'credentials']) {
    const definition = schema
      .match(new RegExp(`CREATE TABLE ${table} \\([\\s\\S]*?\\) STRICT;`))[0]
      .replace('VIRTUAL UNIQUE', 'VIRTUAL NOT NULL UNIQUE')
      .replace('email TEXT UNIQUE', 'email TEXT NOT NULL UNIQUE');
    raw.exec(definition.replace(`CREATE TABLE ${table}`, `CREATE TABLE ${table}_v4`));
    const columns =
      table === 'users' ? 'id,ordinal,data' : 'user_id,email,salt,password_hash,active';
    raw.exec(
      `INSERT INTO ${table}_v4(${columns}) SELECT ${columns} FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_v4 RENAME TO ${table};`,
    );
  }
  raw.exec(
    "CREATE UNIQUE INDEX users_single_operational_responsible ON users(role,entity_id) WHERE role='BRI'; PRAGMA user_version=4; COMMIT; PRAGMA foreign_keys=ON;",
  );
  raw.close();
  store = openStore(dir, { allowCreate: false });
  try {
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.accounts(), credentials);
    assert.equal(store.integrity().schemaVersion, 7);
    assert.ok(readdirSync(dir).some((name) => name.startsWith('before-schema-5-')));
  } finally {
    store.close();
  }
});
