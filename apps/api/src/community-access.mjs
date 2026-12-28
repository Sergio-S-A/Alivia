import { fail } from './domain-core.mjs';

const communityPermissions = ['requests', 'receipts', 'centers', 'members'];

export const isOpenRequest = (d, request) =>
  !request.historicalState &&
  (request.emergencyId == null ||
    d.emergencies.some((e) => e.id === request.emergencyId && e.state === 'ACTIVA'));

export function communityActor(d, user) {
  if (user.role !== 'COM') return user;
  // Existing installations retain their responsible until explicitly migrated.
  if (!d.communityAccessVersion) {
    return { ...user, communityRole: 'REPRESENTATIVE', permissions: [...communityPermissions] };
  }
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
