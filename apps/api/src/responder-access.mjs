import { custodyLines, fail, id, now, requireRole } from './domain-core.mjs';

export const brigadePermissions = ['transfers', 'members'];
export const personalRoles = ['PENDING', 'COM', 'ONG', 'BRI', 'DC'];
export const responderTables = [
  'brigadeMemberships',
  'brigadeAdmissions',
  'responderInvitations',
  'supervisionAccesses',
];

export function initializeResponderAccess(d) {
  for (const key of responderTables) d[key] ??= [];
  if (!d.communityAccessVersion) return;
  d.responderAccessVersion = 1;
  for (const brigade of d.brigades) {
    if (
      d.brigadeMemberships.some(
        (m) => m.brigadeId === brigade.id && m.active && m.role === 'RESPONSIBLE',
      )
    )
      continue;
    const person =
      d.users.find((u) => u.role === 'BRI' && u.entityId === brigade.id && u.active) ??
      d.users.find((u) => u.role === 'BRI' && u.entityId === brigade.id);
    if (!person) fail('La brigada existente necesita conservar su responsable.', 500);
    d.brigadeMemberships.push({
      id: id(),
      userId: person.id,
      brigadeId: brigade.id,
      role: 'RESPONSIBLE',
      permissions: [...brigadePermissions],
      active: true,
      version: 1,
      createdAt: now(),
      source: 'MIGRACION',
    });
  }
  for (const person of d.users.filter((u) => u.role === 'DC')) {
    if (!d.supervisionAccesses.some((a) => a.userId === person.id))
      d.supervisionAccesses.push({
        id: id(),
        userId: person.id,
        active: true,
        version: 1,
        createdAt: now(),
        source: 'MIGRACION',
      });
  }
}

export function responderActor(d, user) {
  if (!d.responderAccessVersion || !user) return user;
  if (user.role === 'DC' && !d.supervisionAccesses.some((a) => a.userId === user.id && a.active))
    fail('Tu acceso de supervisión ya no está activo.', 403);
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

export function requireBrigadePermission(d, user, permission) {
  requireRole(user, 'BRI');
  const actor = responderActor(d, user);
  if (
    d.responderAccessVersion &&
    (permission === 'responsible'
      ? actor.brigadeRole !== 'RESPONSIBLE'
      : !actor.brigadePermissions.includes(permission))
  )
    fail('Tu cuenta no tiene permiso para esta acción en la brigada.', 403);
  return actor;
}

const transportCommands = new Set([
  'CLAIM_DELIVERY',
  'WITHDRAW',
  'ARRIVE',
  'VERIFY_ROUTE',
  'DISPATCH_INCIDENT',
  'RESUME_DISPATCH',
  'OFFER_HANDOFF',
  'ACCEPT_HANDOFF',
  'REQUEST_RETURN',
]);
export function guardResponderCommand(d, user, type) {
  if (transportCommands.has(type)) requireBrigadePermission(d, user, 'transfers');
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

export function brigadeHasOpenDispatches(d, brigadeId) {
  return d.dispatches.some(
    (x) =>
      (x.brigadeId === brigadeId || x.pendingHandoff?.brigadeId === brigadeId) &&
      !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
      (!d.receipts.some((r) => r.dispatchId === x.id && r.final !== false) ||
        x.pendingReturn ||
        x.pendingHandoff ||
        custodyLines(d, x).some((l) => l.quantity > 0)),
  );
}

export function protectBrigadeOperator(d, member, granted, active) {
  if (member.role === 'RESPONSIBLE' || (active && granted.includes('transfers'))) return;
  if (
    brigadeHasOpenDispatches(d, member.brigadeId) &&
    !eligibleBrigade(d, member.brigadeId, member.userId)
  )
    fail(
      'La brigada tiene traslados pendientes. Designa primero otra persona autorizada para operarlos.',
      409,
    );
}
