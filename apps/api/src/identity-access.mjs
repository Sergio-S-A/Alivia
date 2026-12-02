import { audit, fail, id, now, publicUser, requireRole } from './domain-core.mjs';
import { brigadeHasOpenDispatches, eligibleBrigade, personalRoles } from './responder-access.mjs';

export const publicAccessTypes = ['COM', 'ONG', 'BRI'];
export const accessTypes = ['ADMIN', ...publicAccessTypes];
const storedAccessTypes = [...accessTypes, 'DC'];
export const allInvitations = (d) => [
  ...(d.invitations ?? []),
  ...(d.ngoInvitations ?? []),
  ...(d.responderInvitations ?? []),
];
export const normalizeUsername = (value) =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';
export const validUsername = (value) =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{2,31}$/.test(value);
export const identityEnabled = (d) => d.identityAccessVersion === 1;
const owns = (d, userId, accessType) =>
  d.loginAliases?.some((a) => a.userId === userId && a.accessType === accessType);
const outstandingInvite = (i) =>
  !i.revokedAt && !i.acceptedAt && Date.parse(i.expiresAt) > Date.now();

export function aliasFor(d, accessType, username) {
  const name = normalizeUsername(username);
  return d.loginAliases?.find((a) => a.accessType === accessType && a.username === name);
}

function checkUsername(username) {
  if (!validUsername(username))
    fail('Revisa el nombre de usuario.', 422, {
      username:
        'Usa de 3 a 32 letras sin tildes, números, puntos, guiones o guiones bajos, sin espacios.',
    });
}

export function addLoginAlias(d, user, accessType, value, { invitationId, actor = user } = {}) {
  const username = normalizeUsername(value);
  if (!accessTypes.includes(accessType)) fail('Selecciona un tipo de acceso válido.', 422);
  checkUsername(username);
  const existing = aliasFor(d, accessType, username);
  if (existing?.userId === user.id) return existing;
  if (existing || d.loginAliases.some((a) => a.userId === user.id && a.accessType === accessType))
    fail('El usuario ya está reservado para este tipo de acceso.', 409, {
      username: 'Elige otro usuario para este tipo de acceso.',
    });
  if (
    allInvitations(d).some(
      (i) =>
        i.id !== invitationId &&
        i.accessType === accessType &&
        i.username === username &&
        outstandingInvite(i),
    )
  )
    fail('Este usuario está reservado por una invitación vigente.', 409, {
      username: 'Usa la invitación recibida o elige otro usuario.',
    });
  const alias = {
    id: id(),
    userId: user.id,
    accessType,
    username,
    createdAt: now(),
    createdBy: actor.id,
  };
  d.loginAliases.push(alias);
  return alias;
}

export function identityActor(d, user) {
  if (!identityEnabled(d) || !user) return user;
  const aliases = d.loginAliases.filter(
    (a) => a.userId === user.id && accessTypes.includes(a.accessType),
  );
  const alias =
    aliases.find((a) => a.accessType === user.role) ??
    aliases.find((a) => a.accessType === user.selectedAccessType) ??
    aliases.find((a) => a.accessType === user.identityType) ??
    aliases[0];
  return { ...user, username: alias?.username, accessType: alias?.accessType };
}

export function publicIdentity(d, user, accessType) {
  const identity = identityActor(d, user);
  const alias =
    accessType && d.loginAliases?.find((a) => a.userId === user.id && a.accessType === accessType);
  return publicUser(alias ? { ...identity, username: alias.username, accessType } : identity);
}

export function assertPersonalAccess(d, user, accessType) {
  if (identityEnabled(d) && !owns(d, user.id, accessType))
    fail('Primero registra tu usuario para este tipo de acceso.', 409);
}

export function selectLoginContext(d, user, accessType) {
  if (!accessTypes.includes(accessType) || !owns(d, user.id, accessType))
    fail('Usuario o contraseña incorrectos, o cuenta inactiva.', 401);
  user.selectedAccessType = accessType;
  if (
    accessType === 'COM' ||
    accessType === 'ONG' ||
    (accessType === 'BRI' && d.responderAccessVersion)
  ) {
    const rows =
      accessType === 'COM'
        ? d.memberships
        : accessType === 'ONG'
          ? d.ngoMemberships
          : d.brigadeMemberships;
    const entityKey =
      accessType === 'COM' ? 'communeId' : accessType === 'ONG' ? 'ngoId' : 'brigadeId';
    const active = rows.filter(
      (m) =>
        m.userId === user.id &&
        m.active &&
        (accessType !== 'BRI' ||
          d.brigades.some((b) => b.id === m.brigadeId && b.active !== false)),
    );
    const selected = active.find((m) => m[entityKey] === user.entityId) ?? active[0];
    Object.assign(
      user,
      selected
        ? { role: accessType, entityId: selected[entityKey] }
        : { role: 'PENDING', entityId: null },
    );
  } else if (user.role !== accessType) fail('Este acceso no está disponible.', 403);
  return identityActor(d, user);
}

// An invitation binds to an existing identity, or reserves an unclaimed alias.
// Display names and a person's currently selected workspace are never identity keys.
export function invitationRecipient(d, body, accessType) {
  const username = normalizeUsername(body.username);
  checkUsername(username);
  const existing = aliasFor(d, accessType, username);
  if (
    existing &&
    !d.users.some((u) => u.id === existing.userId && u.active && u.accountState === 'ACTIVE')
  )
    fail('Ese usuario pertenece a una cuenta suspendida o de baja.', 409);
  if (
    !existing &&
    allInvitations(d).some(
      (i) => i.accessType === accessType && i.username === username && outstandingInvite(i),
    )
  )
    fail('Ese usuario ya tiene una invitación vigente. Cancélala antes de generar otra.', 409);
  return { username, accessType, targetUserId: existing?.userId ?? null };
}

export function invitationMatches(d, user, invite) {
  if (!identityEnabled(d) || !invite.username) return user.email === invite.email;
  if (invite.targetUserId) return user.id === invite.targetUserId;
  const owned = aliasFor(d, invite.accessType, invite.username);
  return !owned || owned.userId === user.id;
}

export function attachInvitedAccess(d, user, invite) {
  if (!identityEnabled(d) || !invite.username) return;
  if (!invitationMatches(d, user, invite))
    fail('Esta invitación corresponde a otra cuenta personal.', 403);
  addLoginAlias(d, user, invite.accessType, invite.username, { invitationId: invite.id });
}

export const sameInvitationRecipient = (a, b) =>
  a.username ? a.username === b.username && a.accessType === b.accessType : a.email === b.email;
export const identityCommands = new Set([
  'ADD_LOGIN_ACCESS',
  'SET_PRIMARY_ROLE',
  'SET_ACCOUNT_STATE',
]);

export function resolvePrimaryAccessType(d, user) {
  const aliases = (d.loginAliases ?? []).filter(
    (a) => a.userId === user.id && publicAccessTypes.includes(a.accessType),
  );
  if (!aliases.length) return null;
  const hasAlias = (type) => Boolean(type && aliases.some((a) => a.accessType === type));
  const hasActiveRole = (type) => {
    if (!hasAlias(type)) return false;
    if (type === 'COM')
      return Boolean(d.memberships?.some((m) => m.userId === user.id && m.active));
    if (type === 'ONG')
      return Boolean(d.ngoMemberships?.some((m) => m.userId === user.id && m.active));
    if (type === 'BRI')
      return Boolean(
        d.responderAccessVersion &&
        d.brigadeMemberships?.some(
          (m) =>
            m.userId === user.id &&
            m.active &&
            d.brigades?.some((b) => b.id === m.brigadeId && b.active !== false),
        ),
      );
    return false;
  };
  if (hasActiveRole(user.primaryRole)) return user.primaryRole;
  if (hasActiveRole(user.identityType)) return user.identityType;
  if (hasActiveRole(user.role)) return user.role;
  const firstActive = publicAccessTypes.find(hasActiveRole);
  if (firstActive) return firstActive;
  if (hasAlias(user.primaryRole)) return user.primaryRole;
  if (hasAlias(user.identityType)) return user.identityType;
  return aliases[0].accessType;
}

export function executeIdentity(d, actor, type, body) {
  if (!identityEnabled(d))
    fail('Las cuentas por usuario no están habilitadas en esta instalación.', 409);
  const keys =
    type === 'ADD_LOGIN_ACCESS'
      ? ['accessType', 'username']
      : type === 'SET_PRIMARY_ROLE'
        ? ['accessType']
        : ['id', 'version', 'state', 'reason', 'deactivateOwnedOrganizations'];
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    fail('El formulario contiene campos no permitidos.', 422);
  if (type === 'SET_PRIMARY_ROLE') {
    if (!publicAccessTypes.includes(body.accessType))
      fail('Selecciona un rol principal válido.', 422);
    if (!owns(d, actor.id, body.accessType)) fail('Tu cuenta no tiene habilitado ese rol.', 403);
    const person = d.users.find((u) => u.id === actor.id);
    if (!person) fail('Cuenta no disponible.', 404);
    person.primaryRole = body.accessType;
    audit(d, actor, 'ROL_PRINCIPAL_ACTUALIZADO', person.id, { accessType: body.accessType });
    return {
      message: 'Rol principal actualizado. Al iniciar sesión entrarás primero a este espacio.',
    };
  }
  if (type === 'ADD_LOGIN_ACCESS') {
    if (!publicAccessTypes.includes(body.accessType) || !personalRoles.includes(actor.role))
      fail('Este tipo de acceso requiere autorización administrativa.', 403);
    const person = d.users.find((u) => u.id === actor.id);
    addLoginAlias(d, person, body.accessType, body.username);
    audit(d, actor, 'USUARIO_DE_ACCESO_REGISTRADO', person.id, { accessType: body.accessType });
    return { message: 'Usuario registrado. Puedes solicitar el alta de tu organización.' };
  }
  requireRole(actor, 'ADMIN');
  const person = d.users.find((u) => u.id === body.id);
  if (!person || person.identityVersion !== 1) fail('Cuenta no disponible.', 404);
  if (
    !['ACTIVE', 'SUSPENDED', 'DELETED'].includes(body.state) ||
    typeof body.reason !== 'string' ||
    !body.reason.trim() ||
    body.reason.length > 2000
  )
    fail('Indica el estado y el motivo del cambio.', 422);
  if (person.accountVersion !== body.version || person.accountState === body.state)
    fail('La cuenta cambió. Revisa su estado actual.', 409);
  if (person.id === actor.id) fail('No puedes suspender ni dar de baja tu propia cuenta.', 403);
  if (body.state !== 'ACTIVE') {
    if (
      person.role === 'ADMIN' &&
      d.users.filter((u) => u.role === 'ADMIN' && u.active).length <= 1
    )
      fail('Debe conservarse un superadmin activo.', 409);
    const ownedCommunes = d.memberships
      .filter(
        (m) =>
          m.userId === person.id &&
          m.active &&
          m.role === 'REPRESENTATIVE' &&
          d.communes.some((c) => c.id === m.communeId && c.active !== false),
      )
      .map((m) => d.communes.find((c) => c.id === m.communeId))
      .filter(Boolean);
    const ownedNgos = d.ngoMemberships
      .filter(
        (m) =>
          m.userId === person.id &&
          m.active &&
          m.role === 'RESPONSIBLE' &&
          d.ngos.some((n) => n.id === m.ngoId && n.active !== false),
      )
      .map((m) => d.ngos.find((n) => n.id === m.ngoId))
      .filter(Boolean);
    const ownedBrigades = (d.brigadeMemberships ?? [])
      .filter(
        (m) =>
          m.userId === person.id &&
          m.active &&
          m.role === 'RESPONSIBLE' &&
          d.brigades.some((b) => b.id === m.brigadeId && b.active !== false),
      )
      .map((m) => d.brigades.find((b) => b.id === m.brigadeId))
      .filter(Boolean);
    if (ownedCommunes.length || ownedNgos.length || ownedBrigades.length) {
      if (body.deactivateOwnedOrganizations !== true)
        fail('Releva primero a la persona responsable de su organización.', 409);
      for (const commune of ownedCommunes) {
        const reqIds = new Set(
          d.requests.filter((r) => r.communeId === commune.id).map((r) => r.id),
        );
        if (
          d.assignments.some(
            (a) =>
              reqIds.has(a.requestId) &&
              ['RESERVADA', 'SALIDA_AUTORIZADA', 'EN_ENTREGA'].includes(a.state),
          ) ||
          d.dispatches.some(
            (x) =>
              reqIds.has(x.requestId) &&
              !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
              !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
          )
        )
          fail('Concilia los aportes o traslados pendientes antes de desactivar.', 409);
      }
      for (const ngo of ownedNgos) {
        if (
          d.assignments.some(
            (a) =>
              a.ngoId === ngo.id &&
              ['RESERVADA', 'SALIDA_AUTORIZADA', 'EN_ENTREGA'].includes(a.state),
          ) ||
          d.dispatches.some(
            (x) =>
              x.ngoId === ngo.id &&
              !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
              !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
          )
        )
          fail('Concilia los aportes o traslados pendientes antes de desactivar.', 409);
      }
      for (const brigade of ownedBrigades) {
        if (brigadeHasOpenDispatches(d, brigade.id))
          fail('Concilia los aportes o traslados pendientes antes de desactivar.', 409);
      }
      for (const commune of ownedCommunes) {
        commune.active = false;
        commune.version = (commune.version ?? 1) + 1;
        audit(d, actor, 'ORGANIZACION_ESTADO_ACTUALIZADO', commune.id, {
          kind: 'COM',
          active: false,
          reason: body.reason.trim(),
        });
      }
      for (const ngo of ownedNgos) {
        ngo.active = false;
        ngo.version = (ngo.version ?? 1) + 1;
        audit(d, actor, 'ORGANIZACION_ESTADO_ACTUALIZADO', ngo.id, {
          kind: 'ONG',
          active: false,
          reason: body.reason.trim(),
        });
      }
      for (const brigade of ownedBrigades) {
        brigade.active = false;
        brigade.version = (brigade.version ?? 1) + 1;
        audit(d, actor, 'ORGANIZACION_ESTADO_ACTUALIZADO', brigade.id, {
          kind: 'BRI',
          active: false,
          reason: body.reason.trim(),
        });
      }
    }
    if (d.responderAccessVersion) {
      for (const member of d.brigadeMemberships.filter(
        (m) =>
          m.userId === person.id &&
          m.active &&
          d.brigades.some((b) => b.id === m.brigadeId && b.active !== false),
      ))
        if (
          brigadeHasOpenDispatches(d, member.brigadeId) &&
          !eligibleBrigade(d, member.brigadeId, person.id)
        )
          fail(
            'Designa otra persona autorizada para los traslados pendientes antes de suspender esta cuenta.',
            409,
          );
    } else if (
      person.role === 'BRI' &&
      d.dispatches.some(
        (x) =>
          x.brigadeId === person.entityId &&
          !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
          !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
      )
    )
      fail('Resuelve los traslados pendientes antes de suspender esta cuenta.', 409);
  }
  Object.assign(person, {
    accountState: body.state,
    active: body.state === 'ACTIVE',
    accountVersion: person.accountVersion + 1,
    authVersion: (person.authVersion ?? 0) + 1,
    accountChangedAt: now(),
    accountChangedBy: actor.id,
    accountReason: body.reason.trim(),
  });
  if (body.state === 'DELETED') Object.assign(person, { deletedAt: now(), deletedBy: actor.id });
  audit(d, actor, 'ESTADO_CUENTA_ACTUALIZADO', person.id, {
    state: body.state,
    reason: body.reason.trim(),
  });
  return {
    message:
      body.state === 'ACTIVE'
        ? 'Cuenta reactivada. Debe iniciar sesión de nuevo.'
        : body.state === 'SUSPENDED'
          ? 'Cuenta suspendida. Sus sesiones quedan revocadas.'
          : 'Cuenta dada de baja. Su usuario e historial se conservan.',
  };
}

export function identityView(d, user) {
  if (!identityEnabled(d)) return {};
  const isRoot = user.role === 'ADMIN' && user.adminLevel !== 'OPERATOR';
  return {
    identityAccessVersion: 1,
    loginAccesses: d.loginAliases
      .filter((a) => a.userId === user.id)
      .map(({ accessType, username }) => ({ accessType, username })),
    accounts: isRoot
      ? d.users.map((person) => ({
          ...publicIdentity(d, person),
          accountChangedAt: person.accountChangedAt,
          accountChangedBy: person.accountChangedBy,
          accountReason: person.accountReason,
          deletedAt: person.deletedAt,
          accesses: d.loginAliases
            .filter((a) => a.userId === person.id)
            .map(({ accessType, username }) => ({ accessType, username })),
        }))
      : [],
    ...(isRoot ? { adminInvitations: d.adminInvitations ?? [] } : {}),
  };
}

export function validateIdentities(d) {
  if (!identityEnabled(d)) return;
  if (!Array.isArray(d.loginAliases)) fail('Registro de usuarios de acceso inválido.', 500);
  const slots = new Set(),
    people = new Set(),
    ids = new Set();
  for (const alias of d.loginAliases) {
    const slot = `${alias.accessType}:${alias.username}`,
      person = `${alias.userId}:${alias.accessType}`;
    if (
      !storedAccessTypes.includes(alias.accessType) ||
      !validUsername(alias.username) ||
      !d.users.some((u) => u.id === alias.userId) ||
      slots.has(slot) ||
      people.has(person) ||
      ids.has(alias.id)
    )
      fail('Identificador de acceso duplicado o inválido.', 500);
    slots.add(slot);
    people.add(person);
    ids.add(alias.id);
  }
  for (const person of d.users) {
    if (
      person.identityVersion !== 1 ||
      !storedAccessTypes.includes(person.identityType) ||
      !['ACTIVE', 'SUSPENDED', 'DELETED'].includes(person.accountState) ||
      !Number.isSafeInteger(person.accountVersion) ||
      person.accountVersion < 1 ||
      person.active !== (person.accountState === 'ACTIVE') ||
      !owns(d, person.id, person.identityType)
    )
      fail('Estado de cuenta inválido.', 500);
    if (person.role !== 'PENDING' && !owns(d, person.id, person.role))
      fail('La cuenta no tiene usuario para el contexto actual.', 500);
  }
}
