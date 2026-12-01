import { resolvePrimaryAccessType } from '../../src/identity-access.mjs';
import { rolePermissions } from '../../src/modules/identity/permissions.ts';
import { territoryRows } from '../../src/modules/territory/repository.ts';
import { mappedId, invalid } from './source.mjs';

const personalRoles = ['COM', 'ONG', 'BRI'];
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const groups = [
  ['COM', 'communes', 'memberships', 'admissions', 'invitations', 'communeId', 'REPRESENTATIVE'],
  ['ONG', 'ngos', 'ngoMemberships', 'ngoAdmissions', 'ngoInvitations', 'ngoId', 'RESPONSIBLE'],
  [
    'BRI',
    'brigades',
    'brigadeMemberships',
    'brigadeAdmissions',
    'responderInvitations',
    'brigadeId',
    'RESPONSIBLE',
  ],
];
const districts = new Set(
  territoryRows('provinces', '20').items.flatMap((province) =>
    territoryRows('districts', province.code).items.map((row) => row.code),
  ),
);
const usersKey = (id) => mappedId('users', id);
const organizationsKey = (id) => mappedId('organizations', id);
const placesKey = (id) => mappedId('places', id);

export function date(value, collection, id) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))
    invalid(collection, id, 'Falta una fecha válida en el historial.');
  return new Date(value).toISOString();
}

function addAccounts({ state, credentials }, { add, archive }) {
  const aliases = Map.groupBy(state.loginAliases, (alias) => alias.userId);
  const credentialsByUser = new Map(credentials.map((row) => [row.user_id, row]));
  const firstActivity = new Map();
  for (const event of state.audit) {
    if (!firstActivity.has(event.userId)) firstActivity.set(event.userId, event.at);
  }
  const claimedNames = new Map();
  const activeIds = new Set();
  const migratedUsers = new Set();

  for (const user of state.users) {
    const entries = aliases.get(user.id) ?? [];
    const roles = entries.filter(({ accessType }) => personalRoles.includes(accessType));
    if (user.role === 'DC' && !roles.length) {
      archive('retiredAccounts', user.id, user);
      continue;
    }
    const admin = user.role === 'ADMIN';
    const primary = admin
      ? null
      : (resolvePrimaryAccessType(state, user) ??
        [user.primaryRole, user.identityType, user.role].find((role) =>
          personalRoles.includes(role),
        ));
    const usable = entries.filter(({ accessType }) =>
      admin ? accessType === 'ADMIN' : personalRoles.includes(accessType),
    );
    const credential = credentialsByUser.get(user.id);
    const accountState =
      user.accountState === 'DELETED'
        ? 'DELETED'
        : user.active && user.accountState !== 'SUSPENDED' && credential?.active
          ? 'ACTIVE'
          : 'SUSPENDED';
    if (
      user.active &&
      user.accountState !== 'DELETED' &&
      user.accountState !== 'SUSPENDED' &&
      !credential?.active
    )
      invalid('users', user.id, 'La cuenta activa carece de una credencial SQLite activa.');
    const main =
      usable.find(({ accessType }) => accessType === (admin ? 'ADMIN' : primary)) ?? usable[0];
    if (accountState === 'ACTIVE' && (!main || (!admin && !primary)))
      invalid(
        'users',
        user.id,
        'La cuenta activa necesita un usuario único y un acceso compatible.',
      );
    const names = new Set(usable.map(({ username }) => username));
    const username =
      main?.username ?? 'legado.' + usersKey(user.id).replaceAll('-', '').slice(0, 24);
    names.add(username);
    for (const name of names) {
      if (
        !usernamePattern.test(name) ||
        (claimedNames.has(name) && claimedNames.get(name) !== user.id)
      )
        invalid('users', user.id, 'Hay un nombre de usuario no válido o compartido entre cuentas.');
      claimedNames.set(name, user.id);
    }
    const id = usersKey(user.id);
    const created =
      user.createdAt ??
      main?.createdAt ??
      firstActivity.get(user.id) ??
      (state.bootstrap?.userId === user.id ? state.bootstrap.createdAt : null);
    const extraRoles = admin
      ? []
      : [
          ...new Set(
            usable
              .map(({ accessType }) => accessType)
              .filter((role) => role && role !== (primary ?? 'COM')),
          ),
        ];
    const aliasAccessByName = new Map(
      usable.map(({ username: aliasName, accessType }) => [
        aliasName,
        personalRoles.includes(accessType) ? accessType : null,
      ]),
    );
    add('identity.users', {
      id,
      username,
      admin,
      name: user.name,
      primary_role: admin ? null : (primary ?? 'COM'),
      extra_roles: extraRoles,
      version: user.accountVersion ?? 1,
      state: accountState,
      created_at: created ? date(created, 'users', user.id) : null,
    });
    if (!created || user.email || entries.some(({ accessType }) => accessType === 'DC'))
      archive('accountHistory', user.id, {
        email: user.email,
        datedInSource: Boolean(created),
        aliases: entries.filter(({ accessType }) => accessType === 'DC'),
      });
    migratedUsers.add(user.id);
    if (accountState === 'ACTIVE') activeIds.add(user.id);
    if (credential)
      add('identity.credentials', {
        user_id: id,
        salt: credential.salt,
        password_hash: credential.password_hash,
      });
    for (const name of names)
      if (name !== username)
        add('identity.login_aliases', {
          user_id: id,
          username: name,
          access_type: aliasAccessByName.get(name) ?? null,
        });
  }
  return { migratedUsers, activeIds };
}

function location(row, collection, legacyId, optional = false) {
  const position = row.position ?? row.geography?.position;
  if (!position && optional) return { latitude: null, longitude: null, location_reference: null };
  if (
    !Array.isArray(position) ||
    position.length !== 2 ||
    !position.every(Number.isFinite) ||
    Math.abs(position[0]) > 90 ||
    Math.abs(position[1]) > 180
  )
    invalid(collection, legacyId, 'Falta una ubicación válida en SQLite.');
  const reference = row.geography?.reference ?? row.reference ?? row.zone;
  if (typeof reference !== 'string' || !reference.trim())
    invalid(collection, legacyId, 'Falta la referencia de ubicación.');
  return { latitude: position[0], longitude: position[1], location_reference: reference };
}

function district(profile, collection, id) {
  const code = profile.administrativeArea?.districtCode;
  if (!districts.has(code))
    invalid(collection, id, 'Falta verificar el distrito del catálogo de Piura.');
  return code;
}

export function addDirectory(snapshot, sink) {
  const { state } = snapshot;
  const { add, archive } = sink;
  const { migratedUsers, activeIds } = addAccounts(snapshot, sink);
  const organizations = new Map();
  const usersRef = (userId, collection, id) => {
    if (!migratedUsers.has(userId))
      invalid(collection, id, 'No se pudo vincular la cuenta histórica.');
    return usersKey(userId);
  };
  const places = new Map();
  for (const [
    kind,
    entityName,
    membershipName,
    admissionName,
    invitationName,
    entityKey,
    leaderRole,
  ] of groups) {
    for (const row of state[entityName]) {
      const district_code = district(row, entityName, row.id);
      if (organizations.has(row.id))
        invalid(entityName, row.id, 'Identificador compartido entre organizaciones.');
      organizations.set(row.id, { ...row, kind });
      const positivePopulation = (value) =>
        Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : null;
      add('org.organizations', {
        id: organizationsKey(row.id),
        kind,
        district_code,
        name: row.name,
        contact: row.contact ?? null,
        locality: row.locality ?? row.zone ?? null,
        population: positivePopulation(row.population),
        active: row.active !== false,
        version: row.version ?? 1,
        ...location(row, entityName, row.id, kind !== 'COM'),
        created_at: date(row.registeredAt ?? row.createdAt, entityName, row.id),
      });
      if (row.locality || row.population != null)
        archive('organizationHistory', row.id, {
          kind,
          locality: row.locality ?? row.zone,
          population: row.population,
          administrativeArea: row.administrativeArea,
        });
    }
    for (const row of state[membershipName]) {
      const responsible = row.role === leaderRole;
      if (!row.permissions.every((permission) => rolePermissions[kind].includes(permission)))
        invalid(membershipName, row.id, 'La membresía contiene permisos sin equivalencia.');
      add('org.memberships', {
        id: mappedId(membershipName, row.id),
        organization_id: organizationsKey(row[entityKey]),
        user_id: usersRef(row.userId, membershipName, row.id),
        active: row.active,
        responsible,
        permissions: responsible ? rolePermissions[kind] : row.permissions,
        version: row.version ?? 1,
        created_at: date(row.createdAt, membershipName, row.id),
      });
    }
    for (const row of state[admissionName]) {
      if (row.state === 'INVITED' && !row.profile) {
        archive(admissionName, row.id, row);
        continue;
      }
      const profile = row.profile;
      if (!profile)
        invalid(admissionName, row.id, 'El alta no tiene un perfil que se pueda migrar.');
      add('org.admissions', {
        id: mappedId(admissionName, row.id),
        applicant_id: usersRef(row.applicantId, admissionName, row.id),
        kind,
        name: profile.name,
        district_code: district(profile, admissionName, row.id),
        contact: profile.contact ?? null,
        locality: profile.locality ?? profile.zone ?? null,
        population:
          Number.isInteger(profile.population) &&
          profile.population > 0 &&
          profile.population <= 2147483647
            ? profile.population
            : null,
        ...location(profile, admissionName, row.id, kind !== 'COM'),
        state: row.state,
        reviewed_by: row.authorizedBy ? usersRef(row.authorizedBy, admissionName, row.id) : null,
        reviewed_at: row.decidedAt ? date(row.decidedAt, admissionName, row.id) : null,
        reason: row.reason ?? null,
        organization_id: row[entityKey] ? organizationsKey(row[entityKey]) : null,
        created_at: date(row.submittedAt ?? row.createdAt, admissionName, row.id),
      });
    }
    for (const row of state[invitationName]) archive(invitationName, row.id, row);
  }
  for (const [kind, collection, entityKey] of [
    ['COM', 'centers', 'communeId'],
    ['ONG', 'warehouses', 'ngoId'],
  ]) {
    for (const row of state[collection]) {
      if (places.has(row.id))
        invalid(collection, row.id, 'Identificador compartido entre ubicaciones.');
      places.set(row.id, row);
      add('org.places', {
        id: placesKey(row.id),
        organization_id: organizationsKey(row[entityKey]),
        kind,
        name: row.name,
        function: kind === 'COM' ? row.function : null,
        ...location(row, collection, row.id),
        active: row.active !== false,
        version: Math.max(1, row.version ?? 1),
        created_at: date(row.createdAt, collection, row.id),
      });
    }
  }
  return {
    organizations,
    places,
    migratedUsers,
    activeIds,
    usersRef,
    usersKey,
    organizationsKey,
    placesKey,
  };
}
