import { fail } from './domain-core.mjs';

const ngoPermissions = ['inventory', 'contributions', 'deliveries', 'members'];

export function ngoActor(d, user) {
  if (user.role !== 'ONG') return user;
  if (!d.ngoAccessVersion) {
    return { ...user, ngoRole: 'RESPONSIBLE', ngoPermissions: [...ngoPermissions] };
  }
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
