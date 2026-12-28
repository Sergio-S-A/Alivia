import { publicUser } from './domain-core.mjs';

const accessTypes = ['ADMIN', 'COM', 'ONG', 'BRI'];

export const identityEnabled = (d) => d.identityAccessVersion === 1;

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
