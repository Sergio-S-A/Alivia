import { fail } from './domain-core.mjs';

const brigadePermissions = ['transfers', 'members'];

export function responderActor(d, user) {
  if (!d.responderAccessVersion || !user) return user;
  if (user.role === 'DC' && !d.supervisionAccesses.some((a) => a.userId === user.id && a.active)) {
    fail('Tu acceso de supervisión ya no está activo.', 403);
  }
  if (user.role !== 'BRI') return user;
  const brigade = d.brigades.find((b) => b.id === user.entityId && b.active !== false);
  const member = d.brigadeMemberships.find(
    (m) => m.userId === user.id && m.brigadeId === user.entityId && m.active,
  );
  if (!brigade || !member) fail('Tu acceso a esta brigada ya no está activo.', 403);
  return {
    ...user,
    brigadeRole: member.role,
    brigadePermissions:
      member.role === 'RESPONSIBLE' ? [...brigadePermissions] : member.permissions,
    brigadeMembershipId: member.id,
  };
}

export function eligibleBrigade(d, brigadeId, excludedUserId) {
  const brigade = d.brigades.find((b) => b.id === brigadeId && b.active !== false);
  if (!brigade) return false;
  if (!d.responderAccessVersion) return true;
  return d.brigadeMemberships.some(
    (m) =>
      m.brigadeId === brigadeId &&
      m.active &&
      m.userId !== excludedUserId &&
      (m.role === 'RESPONSIBLE' || m.permissions.includes('transfers')) &&
      d.users.some((u) => u.id === m.userId && u.active),
  );
}
