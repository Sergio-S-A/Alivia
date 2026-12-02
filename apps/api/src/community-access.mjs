import { fail } from './domain-core.mjs';

export const communityPermissions = ['requests', 'receipts', 'centers', 'members'];
export const isOpenRequest = (d, request) =>
  !request.historicalState &&
  (request.emergencyId == null ||
    d.emergencies.some((e) => e.id === request.emergencyId && e.state === 'ACTIVA'));

export function communityActor(d, user) {
  if (user.role !== 'COM') return user;
  // Existing installations retain their responsible until explicitly migrated.
  if (!d.communityAccessVersion)
    return { ...user, communityRole: 'REPRESENTATIVE', permissions: [...communityPermissions] };
  const membership = d.memberships?.find(
    (m) => m.userId === user.id && m.communeId === user.entityId && m.active,
  );
  if (!membership) fail('Tu acceso a esta comunidad ya no está activo.', 403);
  return {
    ...user,
    membershipId: membership.id,
    communityRole: membership.role,
    permissions:
      membership.role === 'REPRESENTATIVE' ? [...communityPermissions] : membership.permissions,
  };
}

export function requireCommunityPermission(d, user, permission) {
  const actor = communityActor(d, user);
  if (
    actor.role !== 'COM' ||
    (permission === 'representative'
      ? actor.communityRole !== 'REPRESENTATIVE'
      : !actor.permissions.includes(permission))
  )
    fail('Tu cuenta no tiene permiso para esta acción en la comunidad.', 403);
  return actor;
}

export function guardCommunityCommand(d, user, type) {
  if (['CREATE_REQUEST', 'AMEND_REQUEST'].includes(type))
    requireCommunityPermission(d, user, 'requests');
  if (type === 'RECEIVE') requireCommunityPermission(d, user, 'receipts');
  if (type === 'AUTHORIZE_REPLACEMENT') requireCommunityPermission(d, user, 'representative');
}
