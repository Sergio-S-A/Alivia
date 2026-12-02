import { fail, id, now, requireRole } from './domain-core.mjs';

export const ngoPermissions = ['inventory', 'contributions', 'deliveries', 'members'];
export function initializeNgoAccess(d) {
  d.ngoMemberships ??= [];
  d.ngoAdmissions ??= [];
  d.ngoInvitations ??= [];
  if (!d.communityAccessVersion) return;
  d.ngoAccessVersion = 1;
  for (const ngo of d.ngos) {
    if (d.ngoMemberships.some((m) => m.ngoId === ngo.id && m.active && m.role === 'RESPONSIBLE'))
      continue;
    const person =
      d.users.find((u) => u.role === 'ONG' && u.entityId === ngo.id && u.active) ??
      d.users.find((u) => u.role === 'ONG' && u.entityId === ngo.id);
    if (!person) fail('La ONG existente necesita conservar su responsable.', 500);
    d.ngoMemberships.push({
      id: id(),
      userId: person.id,
      ngoId: ngo.id,
      role: 'RESPONSIBLE',
      permissions: [...ngoPermissions],
      active: true,
      version: 1,
      createdAt: now(),
      createdBy: person.id,
    });
  }
}
export function ngoActor(d, user) {
  if (user.role !== 'ONG') return user;
  if (!d.ngoAccessVersion)
    return { ...user, ngoRole: 'RESPONSIBLE', ngoPermissions: [...ngoPermissions] };
  const member = d.ngoMemberships.find(
    (m) => m.userId === user.id && m.ngoId === user.entityId && m.active,
  );
  if (!member) fail('Tu acceso a esta ONG ya no está activo.', 403);
  return {
    ...user,
    ngoRole: member.role,
    ngoPermissions: member.role === 'RESPONSIBLE' ? [...ngoPermissions] : member.permissions,
    ngoMembershipId: member.id,
  };
}
export function requireNgoPermission(d, user, permission) {
  requireRole(user, 'ONG');
  const actor = ngoActor(d, user);
  if (
    actor.role !== 'ONG' ||
    (permission === 'responsible'
      ? actor.ngoRole !== 'RESPONSIBLE'
      : !actor.ngoPermissions.includes(permission))
  )
    fail('Tu cuenta no tiene permiso para esta acción en la ONG.', 403);
  return actor;
}
const commandPermissions = {
  ADD_STOCK: 'inventory',
  ADJUST_STOCK: 'inventory',
  SET_CAP: 'inventory',
  MARK_LOT: 'inventory',
  COMMIT_SUPPORT: 'contributions',
  PREPARE_DELIVERY: 'deliveries',
  RESOLVE_RESERVATION: 'contributions',
  AUTHORIZE: 'deliveries',
  REASSIGN_DISPATCH: 'deliveries',
  ACCEPT_RETURN: 'deliveries',
  RESOLVE_LOSS: 'deliveries',
};
export function guardNgoCommand(d, user, type) {
  if (commandPermissions[type]) requireNgoPermission(d, user, commandPermissions[type]);
}

export function selectRemainingContext(d, person) {
  const community = d.memberships?.find(
    (m) =>
      m.userId === person.id &&
      m.active &&
      d.communes.some((c) => c.id === m.communeId && c.active !== false),
  );
  const ngo = d.ngoMemberships?.find(
    (m) =>
      m.userId === person.id &&
      m.active &&
      d.ngos.some((n) => n.id === m.ngoId && n.active !== false),
  );
  const brigade = d.brigadeMemberships?.find(
    (m) =>
      m.userId === person.id &&
      m.active &&
      d.brigades.some((b) => b.id === m.brigadeId && b.active !== false),
  );
  Object.assign(
    person,
    community
      ? { role: 'COM', entityId: community.communeId }
      : ngo
        ? { role: 'ONG', entityId: ngo.ngoId }
        : brigade
          ? { role: 'BRI', entityId: brigade.brigadeId }
          : { role: 'PENDING', entityId: null },
  );
}
