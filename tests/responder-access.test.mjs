import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cleanUsernameState } from '../apps/api/src/clean-start.mjs';
import {
  activateAdministrator,
  findInvitation,
  registerIdentity,
} from '../apps/api/src/communities.mjs';
import { openStore } from '../apps/api/src/database.mjs';
import { execute, view } from '../apps/api/src/model.mjs';
import { inspectDatabase } from '../apps/api/src/recovery.mjs';
import { selectLoginContext } from '../apps/api/src/identity-access.mjs';
import { administrativeMetadata } from '../apps/api/src/administrative-territory.mjs';

const password = 'Cuenta-sintetica-para-pruebas!';
const profile = { name: 'Brigada de prueba', zone: 'Zona sintética', contact: '999888777' };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-responders-')),
    { state, token } = cleanUsernameState('admin_test');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const store = openStore(dir, { allowCreate: false });
  t.after(() => {
    try {
      store.close();
    } catch {
      /* The test may have closed the store already. */
    }
  });
  const admin = store.enroll((d) =>
    activateAdministrator(d, { token, name: 'Administración sintética', password }),
  ).user.id;
  const person = (username, accessType = 'BRI', invitationToken) =>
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
  const data = (userId) => view(store.queryScope(store.user(userId)), store.user(userId));
  const brigade = (username, name = username) => {
    const owner = person(username),
      admission = run(owner, 'SUBMIT_BRIGADE', { administrativeArea: piuraArea, ...profile, name });
    const id = run(admin, 'REVIEW_BRIGADE', { id: admission.id, approve: true }).id;
    return { owner, id };
  };
  const inviteMember = (owner, username, permissions = []) => {
    const invite = run(owner, 'INVITE_BRIGADE_MEMBER', { username, permissions });
    return person(username, 'BRI', invite.invitationToken);
  };
  return { dir, store, admin, person, run, data, brigade, inviteMember };
}

test('brigada: cuenta sin permisos, revisión motivada, corrección y alta sin operaciones de ejemplo', (t) => {
  const f = fixture(t),
    applicant = f.person('solicitante');
  assert.equal(f.data(applicant).user.role, 'PENDING');
  assert.deepEqual(f.data(applicant).brigades, []);
  assert.throws(
    () =>
      f.run(applicant, 'SUBMIT_BRIGADE', {
        administrativeArea: piuraArea,
        ...profile,
        contact: '-4',
      }),
    (e) => e.status === 422 && Boolean(e.fields.contact),
  );
  const first = f.run(applicant, 'SUBMIT_BRIGADE', { ...profile, administrativeArea: piuraArea });
  assert.throws(
    () => f.run(applicant, 'REVIEW_BRIGADE', { id: first.id, approve: true }),
    (e) => e.status === 403,
  );
  assert.throws(
    () => f.run(f.admin, 'REVIEW_BRIGADE', { id: first.id, approve: false }),
    (e) => e.status === 422,
  );
  f.run(f.admin, 'REVIEW_BRIGADE', {
    id: first.id,
    approve: false,
    reason: 'Completar contacto institucional',
  });
  assert.equal(f.data(applicant).brigadeAdmissions.at(-1).profile.name, profile.name);
  const second = f.run(applicant, 'SUBMIT_BRIGADE', {
    administrativeArea: piuraArea,
    ...profile,
    name: 'Brigada corregida',
  });
  const registered = f.run(f.admin, 'REVIEW_BRIGADE', { id: second.id, approve: true });
  assert.throws(
    () => f.run(f.admin, 'REVIEW_BRIGADE', { id: second.id, approve: true }),
    (e) => e.status === 409,
  );
  assert.equal(f.data(applicant).user.brigadeRole, 'RESPONSIBLE');
  assert.deepEqual(f.data(applicant).eligibleBrigadeIds, [registered.id]);
  const state = f.store.read();
  for (const key of ['requests', 'dispatches', 'lots', 'emergencies'])
    assert.equal(state[key].length, 0);
  assert.throws(
    () =>
      f.run(applicant, 'SUBMIT_BRIGADE', {
        administrativeArea: piuraArea,
        ...profile,
        name: 'Brigada corregida',
      }),
    (e) => e.status === 409,
  );
});

test('brigada: distrito real opcional no inventa un punto ni limita su zona de actuación', (t) => {
  const f = fixture(t),
    applicant = f.person('territorial');
  const administrativeArea = {
    countryCode: 'PE',
    departmentCode: '20',
    provinceCode: '2001',
    districtCode: '200104',
    catalogVersion: administrativeMetadata.version,
  };
  const admission = f.run(applicant, 'SUBMIT_BRIGADE', {
    ...profile,
    zone: '',
    administrativeArea,
  });
  const id = f.run(f.admin, 'REVIEW_BRIGADE', { id: admission.id, approve: true }).id;
  const brigade = f.store.read().brigades.find((b) => b.id === id);
  assert.equal(brigade.zone, 'CASTILLA');
  assert.equal(brigade.administrativeArea.districtCode, '200104');
  assert.equal(brigade.position, undefined);
  assert.equal(brigade.administrativeArea.pointWithinReference, undefined);
});

test('invitaciones de brigada: reserva por tipo, caducidad, revocación, destinatario y un solo uso', (t) => {
  const f = fixture(t),
    invitation = f.run(f.admin, 'INVITE_BRIGADE', { username: 'invitado' });
  assert.throws(
    () => f.person('invitado'),
    (e) => e.status === 409,
  );
  assert.throws(
    () => f.person('otra_persona', 'BRI', invitation.invitationToken),
    (e) => e.status === 403,
  );
  const invited = f.person('invitado', 'BRI', invitation.invitationToken);
  const result = f.run(invited, 'SUBMIT_BRIGADE', { ...profile, administrativeArea: piuraArea });
  assert.equal(f.store.read().brigades[0].id, result.id);
  assert.equal(f.store.read().brigades[0].authorizedBy, f.admin);
  assert.throws(
    () => f.run(invited, 'ACCEPT_INVITATION', { token: invitation.invitationToken }),
    (e) => e.status === 410,
  );
  const revoked = f.run(f.admin, 'INVITE_BRIGADE', { username: 'cancelada' });
  f.run(f.admin, 'REVOKE_RESPONDER_INVITATION', { id: revoked.id });
  assert.throws(
    () => f.person('cancelada', 'BRI', revoked.invitationToken),
    (e) => e.status === 410,
  );
  const expired = f.run(f.admin, 'INVITE_BRIGADE', { username: 'vencida' });
  f.store.update((d) => {
    d.responderInvitations.find((i) => i.id === expired.id).expiresAt = '2000-01-01T00:00:00.000Z';
  });
  assert.throws(
    () => findInvitation(f.store.read(), expired.invitationToken),
    (e) => e.status === 410,
  );
  assert.ok(!JSON.stringify(f.data(f.admin).responderInvitations).includes('tokenHash'));
});

test('equipo de brigada: consulta, delegación sin escalamiento y aislamiento entre equipos', (t) => {
  const f = fixture(t),
    first = f.brigade('primera'),
    other = f.brigade('segunda');
  const reader = f.inviteMember(first.owner, 'consulta'),
    manager = f.inviteMember(first.owner, 'equipo', ['members']);
  assert.equal(f.data(reader).user.brigadeRole, 'MEMBER');
  assert.deepEqual(f.data(reader).user.brigadePermissions, []);
  assert.deepEqual(f.data(reader).brigadeTeam, []);
  assert.deepEqual(f.data(reader).responderInvitations, []);
  assert.throws(
    () => f.run(reader, 'WITHDRAW', { id: 'ajeno', complete: true }),
    (e) => e.status === 403,
  );
  assert.throws(
    () =>
      f.run(manager, 'INVITE_BRIGADE_MEMBER', { username: 'escalado', permissions: ['transfers'] }),
    (e) => e.status === 403,
  );
  const ownerMembership = f.store.read().brigadeMemberships.find((m) => m.userId === first.owner);
  assert.throws(
    () =>
      f.run(manager, 'UPDATE_BRIGADE_MEMBER', {
        id: ownerMembership.id,
        version: 1,
        active: true,
        permissions: [],
      }),
    (e) => e.status === 403,
  );
  assert.throws(
    () => f.run(reader, 'SWITCH_BRIGADE', { brigadeId: other.id }),
    (e) => e.status === 403,
  );
  const invitation = f.run(manager, 'INVITE_BRIGADE_MEMBER', {
    username: 'pendiente',
    permissions: [],
  });
  const managerMembership = f.store.read().brigadeMemberships.find((m) => m.userId === manager);
  f.run(first.owner, 'UPDATE_BRIGADE_MEMBER', {
    id: managerMembership.id,
    version: managerMembership.version,
    active: true,
    permissions: [],
  });
  assert.throws(
    () => f.person('pendiente', 'BRI', invitation.invitationToken),
    (e) => e.status === 410,
  );
});

test('una invitación nueva recupera un registro de brigada cuya autorización inicial venció', (t) => {
  const f = fixture(t),
    first = f.run(f.admin, 'INVITE_BRIGADE', { username: 'renovada' });
  const person = f.person('renovada', 'BRI', first.invitationToken);
  f.store.update((d) => {
    d.responderInvitations.find((i) => i.id === first.id).expiresAt = '2000-01-01T00:00:00.000Z';
  });
  assert.throws(
    () => f.run(person, 'SUBMIT_BRIGADE', { ...profile, administrativeArea: piuraArea }),
    (e) => e.status === 410,
  );
  const second = f.run(f.admin, 'INVITE_BRIGADE', { username: 'renovada' });
  f.run(person, 'ACCEPT_INVITATION', { token: second.invitationToken });
  f.run(person, 'SUBMIT_BRIGADE', { ...profile, administrativeArea: piuraArea });
  assert.equal(f.store.read().brigadeAdmissions.length, 1);
  assert.equal(f.store.read().brigades.length, 1);
  assert.equal(f.store.read().responderInvitations.filter((i) => i.acceptedAt).length, 2);
});

test('la supervisión retirada no se concede a cuentas nuevas', (t) => {
  const f = fixture(t),
    person = f.person('persona', 'COM');
  assert.throws(
    () => f.person('publico', 'DC'),
    (e) => e.status === 403,
  );
  assert.throws(
    () => f.run(f.admin, 'INVITE_SUPERVISOR', { username: 'supervision' }),
    (e) => e.status === 404,
  );
  assert.throws(
    () => f.run(person, 'SWITCH_SUPERVISION', {}),
    (e) => e.status === 404,
  );
  assert.deepEqual(
    f.data(person).loginAccesses.map((a) => a.accessType),
    ['COM'],
  );
});

test('contextos: una persona conserva comunidad y varias brigadas sin mezclar permisos', (t) => {
  const f = fixture(t),
    one = f.brigade('uno'),
    two = f.brigade('dos'),
    person = f.person('persona', 'COM');
  const invite = f.run(one.owner, 'INVITE_BRIGADE_MEMBER', {
    username: 'operador',
    permissions: ['transfers'],
  });
  f.run(person, 'ACCEPT_INVITATION', { token: invite.invitationToken });
  const next = f.run(two.owner, 'INVITE_BRIGADE_MEMBER', { username: 'operador', permissions: [] });
  f.run(person, 'ACCEPT_INVITATION', { token: next.invitationToken });
  f.run(person, 'SWITCH_BRIGADE', { brigadeId: one.id });
  assert.deepEqual(f.data(person).user.brigadePermissions, ['transfers']);
  f.run(person, 'SWITCH_BRIGADE', { brigadeId: two.id });
  assert.deepEqual(f.data(person).user.brigadePermissions, []);
  const member = f.store
    .read()
    .brigadeMemberships.find((m) => m.userId === person && m.brigadeId === two.id);
  f.run(two.owner, 'UPDATE_BRIGADE_MEMBER', {
    id: member.id,
    version: member.version,
    active: false,
    permissions: [],
  });
  assert.equal(f.data(person).brigadeMemberships.length, 1);
  assert.equal(
    f.data(person).loginAccesses.some((a) => a.accessType === 'COM'),
    true,
  );
  f.store.update((d) =>
    selectLoginContext(
      d,
      d.users.find((u) => u.id === person),
      'COM',
    ),
  );
  assert.equal(f.store.user(person).role, 'PENDING');
});

test('relevo de brigada: preserva entidad, consulta anterior, revoca sesiones y admite sucesor invitado', (t) => {
  const f = fixture(t),
    b = f.brigade('responsable'),
    next = f.inviteMember(b.owner, 'sucesor');
  assert.throws(
    () => f.store.replaceResponsible(b.owner, { name: 'Relevo externo' }, 'prueba', 'Prueba'),
    /superadmin/,
  );
  assert.throws(
    () =>
      f.run(f.admin, 'SET_ACCOUNT_STATE', {
        id: b.owner,
        version: 1,
        state: 'SUSPENDED',
        reason: 'Prueba',
      }),
    (e) => e.status === 409,
  );
  const member = f.store.read().brigadeMemberships.find((m) => m.userId === next);
  f.run(f.admin, 'TRANSFER_BRIGADE_RESPONSIBLE', {
    brigadeId: b.id,
    membershipId: member.id,
    version: 1,
    reason: 'Relevo de prueba',
  });
  assert.equal(f.store.read().brigades[0].id, b.id);
  assert.deepEqual(f.data(b.owner).user.brigadePermissions, []);
  assert.ok(f.store.user(next).authVersion > 0);
  const invite = f.run(f.admin, 'INVITE_BRIGADE_RESPONSIBLE', {
    brigadeId: b.id,
    username: 'sucesor_invitado',
    reason: 'Relevo autorizado',
  });
  const last = f.person('sucesor_invitado', 'BRI', invite.invitationToken);
  assert.equal(f.store.read().brigades[0].responsibleId, last);
  assert.deepEqual(f.data(next).user.brigadePermissions, []);
  f.run(f.admin, 'SET_ACCOUNT_STATE', {
    id: b.owner,
    version: 1,
    state: 'SUSPENDED',
    reason: 'Relevo concluido',
  });
});

test('brigada desactivada: sale de elegibles, pierde contexto y no admite cambios de estado antiguos', (t) => {
  const f = fixture(t),
    b = f.brigade('desactivar');
  f.run(f.admin, 'SET_BRIGADE_ACTIVE', {
    id: b.id,
    version: 1,
    active: false,
    reason: 'Pausa de prueba',
  });
  assert.deepEqual(f.data(b.owner).brigadeMemberships, []);
  assert.equal(f.store.user(b.owner).role, 'PENDING');
  assert.throws(
    () => f.run(b.owner, 'SWITCH_BRIGADE', { brigadeId: b.id }),
    (e) => e.status === 403,
  );
  assert.throws(
    () =>
      f.run(f.admin, 'SET_BRIGADE_ACTIVE', {
        id: b.id,
        version: 1,
        active: true,
        reason: 'Prueba',
      }),
    (e) => e.status === 409,
  );
  f.run(f.admin, 'SET_BRIGADE_ACTIVE', {
    id: b.id,
    version: 2,
    active: true,
    reason: 'Reanudación de prueba',
  });
  f.run(b.owner, 'SWITCH_BRIGADE', { brigadeId: b.id });
  assert.deepEqual(f.data(b.owner).eligibleBrigadeIds, [b.id]);
});

test('relevo reversible conserva un único responsable y una invitación antigua no revive tras volver al anterior', (t) => {
  const f = fixture(t),
    b = f.brigade('original'),
    next = f.inviteMember(b.owner, 'relevo');
  const invite = f.run(f.admin, 'INVITE_BRIGADE_RESPONSIBLE', {
    brigadeId: b.id,
    username: 'sucesion_antigua',
    reason: 'Invitación anterior al relevo',
  });
  let state = f.store.read();
  f.run(f.admin, 'TRANSFER_BRIGADE_RESPONSIBLE', {
    brigadeId: b.id,
    membershipId: state.brigadeMemberships.find((m) => m.userId === next).id,
    version: 1,
    reason: 'Primer relevo',
  });
  state = f.store.read();
  f.run(f.admin, 'TRANSFER_BRIGADE_RESPONSIBLE', {
    brigadeId: b.id,
    membershipId: state.brigadeMemberships.find((m) => m.userId === b.owner).id,
    version: 2,
    reason: 'Retorno de la responsabilidad',
  });
  assert.equal(f.store.read().brigades[0].responsibleId, b.owner);
  assert.equal(
    f.store.read().brigadeMemberships.filter((m) => m.active && m.role === 'RESPONSIBLE').length,
    1,
  );
  assert.throws(
    () => findInvitation(f.store.read(), invite.invitationToken),
    (e) => e.status === 410,
  );
  assert.equal(f.store.integrity().ok, true);
});

test('migración v5 a v6 respalda y conserva registros, cuentas y credenciales sin inventar autorizadores', (t) => {
  const f = fixture(t),
    b = f.brigade('migracion'),
    historical = f.person('supervision', 'COM');
  f.store.update((d) => {
    const user = d.users.find((row) => row.id === historical);
    Object.assign(user, { role: 'DC', identityType: 'DC', primaryRole: 'DC' });
    d.loginAliases.find((row) => row.userId === historical).accessType = 'DC';
    d.supervisionAccesses.push({
      id: 'legacy-dc',
      userId: historical,
      active: true,
      version: 1,
      createdAt: '2026-10-10',
    });
  });
  const before = f.store.read(),
    credentials = f.store.accounts();
  f.store.close();
  const raw = new DatabaseSync(join(f.dir, 'state.sqlite'));
  raw.exec(
    "DROP TABLE responderInvitations; DROP TABLE brigadeAdmissions; DROP TABLE brigadeMemberships; DROP TABLE supervisionAccesses; DELETE FROM settings WHERE key='responderAccessVersion'; CREATE UNIQUE INDEX users_single_operational_responsible ON users(role,entity_id) WHERE role='BRI'; PRAGMA user_version=5;",
  );
  raw.close();
  const migrated = openStore(f.dir, { allowCreate: false });
  try {
    const after = migrated.read();
    for (const key of [
      'users',
      'loginAliases',
      'brigades',
      'requests',
      'dispatches',
      'receipts',
      'audit',
    ])
      assert.deepEqual(after[key], before[key]);
    assert.deepEqual(migrated.accounts(), credentials);
    assert.equal(migrated.integrity().schemaVersion, 7);
    assert.equal(after.brigadeMemberships.find((m) => m.brigadeId === b.id).source, 'MIGRACION');
    assert.equal(after.supervisionAccesses[0].createdBy, undefined);
    const backup = join(
      f.dir,
      readdirSync(f.dir).find((n) => n.startsWith('before-schema-6-')),
    );
    assert.equal(inspectDatabase(backup).schemaVersion, 5);
    assert.equal(statSync(backup).mode & 0o777, 0o600);
  } finally {
    migrated.close();
  }
  const reopened = openStore(f.dir, { allowCreate: false });
  try {
    assert.equal(reopened.read().brigadeMemberships.length, 1);
  } finally {
    reopened.close();
  }
});
