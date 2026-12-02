import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../apps/api/src/database.mjs';
import { cleanState } from '../apps/api/src/clean-start.mjs';
import {
  activateAdministrator,
  registerIdentity,
  findInvitation,
} from '../apps/api/src/communities.mjs';
import { execute, view } from '../apps/api/src/model.mjs';
import { ngoActor, ngoPermissions } from '../apps/api/src/ngo-access.mjs';
import { inspectDatabase } from '../apps/api/src/recovery.mjs';

const password = 'Credencial-sintetica-ONG-2026!';
const profile = {
  name: 'ONG de prueba',
  zone: 'Localidad de prueba',
  contact: 'contacto@example.test',
};
const warehouse = {
  name: 'Almacén de prueba',
  position: [-5.19, -80.63],
  reference: 'Referencia sintética',
  locationConfirmed: true,
};
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-ngo-')),
    { state, token } = cleanState('admin@example.test');
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  const store = openStore(dir, { allowCreate: false });
  const admin = store.enroll((d) =>
    activateAdministrator(d, { token, name: 'Administración', password }),
  ).user.id;
  const person = (email, invitationToken) =>
    store.enroll((d) =>
      registerIdentity(d, {
        name: email.split('@')[0],
        email,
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
  const owner = person('responsable@example.test');
  const admission = run(owner, 'SUBMIT_NGO', { ...profile, administrativeArea: piuraArea }).id;
  const ngo = run(admin, 'REVIEW_NGO', { id: admission, approve: true }).id;
  const as = (userId) => view(store.queryScope(store.user(userId)), store.user(userId));
  return { store, dir, admin, person, run, owner, ngo, as };
}

test('alta de ONG exige revisión, crea equipo responsable y empieza sin inventario ni almacenes ficticios', () => {
  const f = fixture();
  try {
    const data = f.as(f.owner);
    assert.equal(data.user.role, 'ONG');
    assert.equal(data.user.ngoRole, 'RESPONSIBLE');
    assert.deepEqual(data.user.ngoPermissions, ngoPermissions);
    assert.equal(data.ngos.length, 1);
    assert.deepEqual(data.warehouses, []);
    assert.equal(
      data.stock.every((s) => s.physical === 0),
      true,
    );
    const next = f.person('otra@example.test');
    const before = f.store.read();
    for (const contact of ['hola', '123', '-12345678'])
      assert.throws(
        () =>
          f.run(next, 'SUBMIT_NGO', {
            administrativeArea: piuraArea,
            ...profile,
            name: 'Otra ONG',
            contact,
          }),
        (e) => e.status === 422 && Boolean(e.fields.contact),
      );
    assert.throws(
      () => f.run(next, 'REVIEW_NGO', { id: before.ngoAdmissions[0].id, approve: true }),
      (e) => e.status === 403,
    );
    assert.throws(
      () => f.run(next, 'SUBMIT_NGO', { administrativeArea: piuraArea, ...profile, contact: '  ' }),
      (e) => e.status === 422 && Boolean(e.fields.contact),
    );
    assert.throws(
      () => f.run(next, 'SUBMIT_NGO', { ...profile, administrativeArea: piuraArea }),
      (e) => e.status === 409,
    );
    assert.deepEqual(f.store.read(), before);
    const id = f.run(next, 'SUBMIT_NGO', {
      administrativeArea: piuraArea,
      ...profile,
      name: 'Otra ONG',
    }).id;
    assert.throws(
      () => f.run(f.admin, 'REVIEW_NGO', { id, approve: false, reason: ' ' }),
      (e) => e.status === 422,
    );
    f.run(f.admin, 'REVIEW_NGO', { id, approve: false, reason: 'Datos incompletos de prueba' });
    assert.match(f.as(next).ngoAdmissions[0].reason, /incompletos/);
  } finally {
    f.store.close();
  }
});

test('invitación de ONG autoriza el alta una vez y respeta correo, vencimiento y revocación', () => {
  const f = fixture();
  try {
    const invite = f.run(f.admin, 'INVITE_NGO', { email: 'invitada@example.test' });
    assert.equal(findInvitation(f.store.read(), invite.invitationToken).kind, 'NGO');
    assert.throws(
      () => f.person('equivocada@example.test', invite.invitationToken),
      (e) => e.status === 403,
    );
    const owner = f.person('invitada@example.test', invite.invitationToken);
    f.run(owner, 'SUBMIT_NGO', { administrativeArea: piuraArea, ...profile, name: 'ONG invitada' });
    assert.equal(f.as(owner).user.role, 'ONG');
    assert.throws(
      () => f.run(owner, 'ACCEPT_INVITATION', { token: invite.invitationToken }),
      (e) => e.status === 410,
    );
    const revoked = f.run(f.admin, 'INVITE_NGO', { email: 'revocada@example.test' });
    f.run(f.admin, 'REVOKE_NGO_INVITATION', { id: revoked.id });
    assert.throws(
      () => findInvitation(f.store.read(), revoked.invitationToken),
      (e) => e.status === 410,
    );
    const expired = f.run(f.admin, 'INVITE_NGO', { email: 'vencida@example.test' });
    f.store.update((d) => {
      d.ngoInvitations.find((i) => i.id === expired.id).expiresAt = '2000-01-01T00:00:00Z';
    });
    assert.throws(
      () => findInvitation(f.store.read(), expired.invitationToken),
      (e) => e.status === 410,
    );
  } finally {
    f.store.close();
  }
});

test('equipo de ONG aplica permisos en servidor, sin autoescalamiento ni cruce entre organizaciones', () => {
  const f = fixture();
  try {
    const invite = f.run(f.owner, 'INVITE_NGO_MEMBER', {
      email: 'inventario@example.test',
      permissions: ['inventory'],
    });
    const member = f.person('inventario@example.test', invite.invitationToken);
    assert.equal(f.as(member).user.ngoRole, 'MEMBER');
    assert.deepEqual(f.as(member).ngoTeam, []);
    assert.deepEqual(f.as(member).ngoInvitations, []);
    const w = f.run(member, 'SAVE_WAREHOUSE', warehouse).id;
    f.run(member, 'ADD_STOCK', { productId: 'frazada', warehouseId: w, quantity: 10 });
    for (const [type, payload] of [
      ['INVITE_NGO_MEMBER', { email: 'otra@example.test', permissions: [] }],
      ['AUTHORIZE', { id: 'unknown' }],
      [
        'COMMIT_SUPPORT',
        {
          id: 'unknown',
          version: 1,
          warehouseId: 'unknown',
          lines: [{ productId: 'frazada', quantity: 1 }],
        },
      ],
      ['UPDATE_NGO', { ...profile, version: 1 }],
    ]) {
      const before = f.store.read();
      assert.throws(
        () => f.run(member, type, payload),
        (e) => e.status === 403,
      );
      assert.deepEqual(f.store.read(), before);
    }
    const observerInvite = f.run(f.owner, 'INVITE_NGO_MEMBER', {
      email: 'consulta@example.test',
      permissions: [],
    });
    const observer = f.person('consulta@example.test', observerInvite.invitationToken);
    assert.throws(
      () => f.run(observer, 'ADD_STOCK', { productId: 'frazada', warehouseId: w, quantity: 1 }),
      (e) => e.status === 403,
    );
    const other = f.person('otro-responsable@example.test');
    const admission = f.run(other, 'SUBMIT_NGO', {
      administrativeArea: piuraArea,
      ...profile,
      name: 'ONG ajena',
    }).id;
    f.run(f.admin, 'REVIEW_NGO', { id: admission, approve: true });
    assert.equal(f.as(other).warehouses.length, 0);
    assert.equal(f.as(other).lots.length, 0);
    assert.throws(
      () => f.run(other, 'ADD_STOCK', { productId: 'frazada', warehouseId: w, quantity: 1 }),
      (e) => e.status === 404,
    );
    const membership = f.as(f.owner).ngoTeam.find((m) => m.userId === member);
    f.run(f.owner, 'UPDATE_NGO_MEMBER', {
      id: membership.id,
      version: membership.version,
      active: false,
      permissions: [],
    });
    assert.equal(f.store.user(member).role, 'PENDING');
    assert.ok(
      f.store.read().audit.some((a) => a.userId === member && a.type === 'INGRESO_INVENTARIO'),
    );
  } finally {
    f.store.close();
  }
});

test('gestor de equipo no puede delegar más permisos ni alterar al responsable o su acceso', () => {
  const f = fixture();
  try {
    const invite = f.run(f.owner, 'INVITE_NGO_MEMBER', {
      email: 'equipo@example.test',
      permissions: ['members'],
    });
    const member = f.person('equipo@example.test', invite.invitationToken),
      rows = f.as(f.owner).ngoTeam;
    assert.throws(
      () =>
        f.run(member, 'INVITE_NGO_MEMBER', {
          email: 'elevado@example.test',
          permissions: ['inventory'],
        }),
      (e) => e.status === 403,
    );
    for (const row of rows)
      assert.throws(
        () =>
          f.run(member, 'UPDATE_NGO_MEMBER', {
            id: row.id,
            version: row.version,
            active: true,
            permissions: ['members'],
          }),
        (e) => e.status === 403,
      );
    const stale = f.run(member, 'INVITE_NGO_MEMBER', {
      email: 'futura@example.test',
      permissions: [],
    });
    const membership = rows.find((m) => m.userId === member);
    f.run(f.owner, 'UPDATE_NGO_MEMBER', {
      id: membership.id,
      version: membership.version,
      active: true,
      permissions: [],
    });
    assert.throws(
      () => findInvitation(f.store.read(), stale.invitationToken),
      (e) => e.status === 410,
    );
  } finally {
    f.store.close();
  }
});

test('almacenes conservan existencias, rechazan desactivación con compromisos y no aceptan nuevos ingresos desactivados', () => {
  const f = fixture();
  try {
    for (const position of [null, [91, 0], [0, 181], [0], [NaN, 0]])
      assert.throws(
        () => f.run(f.owner, 'SAVE_WAREHOUSE', { ...warehouse, position }),
        (e) => e.status === 422 && Boolean(e.fields.position),
      );
    assert.throws(
      () => f.run(f.owner, 'SAVE_WAREHOUSE', { ...warehouse, locationConfirmed: false }),
      (e) => e.status === 422,
    );
    const w = f.run(f.owner, 'SAVE_WAREHOUSE', warehouse).id;
    assert.equal(f.as(f.owner).warehouses[0].version, 1);
    f.run(f.owner, 'ADD_STOCK', { productId: 'frazada', warehouseId: w, quantity: 2 });
    const before = f.store.read();
    assert.throws(
      () => f.run(f.owner, 'SET_WAREHOUSE_ACTIVE', { id: w, version: 1, active: false }),
      (e) => e.status === 409,
    );
    assert.deepEqual(f.store.read(), before);
    const empty = f.run(f.owner, 'SAVE_WAREHOUSE', { ...warehouse, name: 'Almacén vacío' }).id;
    f.run(f.owner, 'SET_WAREHOUSE_ACTIVE', { id: empty, version: 1, active: false });
    assert.throws(
      () => f.run(f.owner, 'ADD_STOCK', { productId: 'frazada', warehouseId: empty, quantity: 1 }),
      (e) => e.status === 422,
    );
    assert.throws(
      () => f.run(f.owner, 'SAVE_WAREHOUSE', { ...warehouse, id: w, version: 0 }),
      (e) => e.status === 409,
    );
  } finally {
    f.store.close();
  }
});

test('cambio de responsable conserva historia, revoca sesiones y no permite dos responsables', () => {
  const f = fixture();
  try {
    const invite = f.run(f.owner, 'INVITE_NGO_MEMBER', {
      email: 'sucesora@example.test',
      permissions: [],
    });
    const next = f.person('sucesora@example.test', invite.invitationToken),
      membership = f.as(f.owner).ngoTeam.find((m) => m.userId === next);
    f.run(f.admin, 'TRANSFER_NGO_RESPONSIBLE', {
      ngoId: f.ngo,
      membershipId: membership.id,
      version: 1,
      reason: 'Relevo sintético autorizado',
    });
    assert.equal(ngoActor(f.store.read(), f.store.user(next)).ngoRole, 'RESPONSIBLE');
    assert.deepEqual(ngoActor(f.store.read(), f.store.user(f.owner)).ngoPermissions, []);
    assert.equal(
      f.store
        .read()
        .ngoMemberships.filter((m) => m.ngoId === f.ngo && m.active && m.role === 'RESPONSIBLE')
        .length,
      1,
    );
    assert.ok(f.store.user(next).authVersion > 0);
    assert.ok(f.store.user(f.owner).authVersion > 0);
  } finally {
    f.store.close();
  }
});

test('una cuenta conserva comunidad y ONG al cambiar contexto y retirar una membresía', () => {
  const f = fixture();
  try {
    const community = f.run(f.owner, 'SUBMIT_COMMUNITY', {
      administrativeArea: piuraArea,
      name: 'Comunidad de prueba',
      zone: 'Localidad',
      population: null,
      ...warehouse,
    }).id;
    const communeId = f.run(f.admin, 'REVIEW_ADMISSION', { id: community, approve: true }).id;
    f.run(f.owner, 'SWITCH_COMMUNITY', { communeId });
    assert.equal(f.as(f.owner).user.role, 'COM');
    f.run(f.owner, 'SWITCH_NGO', { ngoId: f.ngo });
    assert.equal(f.as(f.owner).user.role, 'ONG');
    assert.equal(f.as(f.owner).memberships.length, 1);
    assert.equal(f.as(f.owner).ngoMemberships.length, 1);
    const ngoInvite = f.run(f.owner, 'INVITE_NGO_MEMBER', {
      email: 'doble@example.test',
      permissions: [],
    });
    const dual = f.person('doble@example.test', ngoInvite.invitationToken);
    f.run(f.owner, 'SWITCH_COMMUNITY', { communeId });
    const communityInvite = f.run(f.owner, 'INVITE_MEMBER', {
      email: 'doble@example.test',
      permissions: [],
    });
    f.run(dual, 'ACCEPT_INVITATION', { token: communityInvite.invitationToken });
    f.run(f.owner, 'SWITCH_NGO', { ngoId: f.ngo });
    const ngoMember = f.as(f.owner).ngoTeam.find((m) => m.userId === dual);
    f.run(f.owner, 'UPDATE_NGO_MEMBER', {
      id: ngoMember.id,
      version: ngoMember.version,
      active: false,
      permissions: [],
    });
    assert.equal(f.store.user(dual).role, 'COM');
    assert.equal(f.as(dual).memberships.length, 1);
    assert.equal(f.as(dual).ngoMemberships.length, 0);
    const rejoin = f.run(f.owner, 'INVITE_NGO_MEMBER', {
      email: 'doble@example.test',
      permissions: [],
    });
    f.run(dual, 'ACCEPT_INVITATION', { token: rejoin.invitationToken });
    f.run(f.owner, 'SWITCH_COMMUNITY', { communeId });
    const communityMember = f.as(f.owner).team.find((m) => m.userId === dual);
    f.run(f.owner, 'UPDATE_MEMBER', {
      id: communityMember.id,
      version: communityMember.version,
      active: false,
      permissions: [],
    });
    assert.equal(f.store.user(dual).role, 'ONG');
    assert.equal(f.as(dual).memberships.length, 0);
    assert.equal(f.as(dual).ngoMemberships.length, 1);
  } finally {
    f.store.close();
  }
});

test('migración v3 conserva registros y credenciales y crea un respaldo verificable, también si se repite el arranque', () => {
  const f = fixture(),
    before = f.store.read(),
    credential = f.store.credential(f.owner);
  f.store.close();
  const raw = new DatabaseSync(join(f.dir, 'state.sqlite'));
  raw.exec(
    "DROP TABLE responderInvitations; DROP TABLE brigadeAdmissions; DROP TABLE brigadeMemberships; DROP TABLE supervisionAccesses; DROP TABLE loginAliases; DROP TABLE ngoMemberships; DROP TABLE ngoAdmissions; DROP TABLE ngoInvitations; DELETE FROM settings WHERE key = 'ngoAccessVersion'; DROP INDEX IF EXISTS users_single_operational_responsible; CREATE UNIQUE INDEX users_single_operational_responsible ON users(role, entity_id) WHERE role IN ('ONG','BRI'); PRAGMA user_version=3;",
  );
  raw.close();
  const store = openStore(f.dir, { allowCreate: false });
  try {
    const after = store.read();
    for (const key of [
      'users',
      'ngos',
      'warehouses',
      'lots',
      'requests',
      'assignments',
      'dispatches',
      'receipts',
      'audit',
    ])
      assert.deepEqual(after[key], before[key]);
    assert.deepEqual(store.credential(f.owner), credential);
    assert.equal(store.integrity().schemaVersion, 7);
    assert.equal(after.ngoMemberships.length, 1);
    assert.equal(after.ngoMemberships[0].userId, f.owner);
    const backup = readdirSync(f.dir).find((name) => name.startsWith('before-schema-4-'));
    assert.ok(backup);
    assert.equal(inspectDatabase(join(f.dir, backup)).schemaVersion, 3);
    const isolated = mkdtempSync(join(tmpdir(), 'alivia-ngo-restore-'));
    copyFileSync(join(f.dir, backup), join(isolated, 'state.sqlite'));
    const restored = openStore(isolated, { allowCreate: false });
    assert.deepEqual(restored.credential(f.owner), credential);
    restored.close();
  } finally {
    store.close();
  }
  const reopened = openStore(f.dir, { allowCreate: false });
  try {
    assert.equal(reopened.read().ngoMemberships.length, 1);
  } finally {
    reopened.close();
  }
});
