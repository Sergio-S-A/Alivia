import type { z } from 'zod';
import type { permission, role, session } from '@alivia/contracts/api';
import { fail } from '../../infra/database.ts';

export type Permission = z.infer<typeof permission>;
export type Role = z.infer<typeof role>;
export type Actor = z.infer<typeof session>;
export const rolePermissions: Record<Role, Permission[]> = {
  COM: ['requests', 'receipts', 'centers', 'members'],
  ONG: ['inventory', 'contributions', 'deliveries', 'members'],
  BRI: ['transfers', 'members'],
};

export function need(actor: Actor, role: Role, permission: Permission): string {
  if (actor.role !== role || !actor.organizationId || !actor.permissions.includes(permission))
    fail(403, 'Tu cuenta no tiene permiso para esta operación.');
  return actor.organizationId;
}

export function requireAdmin(actor: Actor) {
  if (actor.role !== 'ADMIN') fail(403, 'Acceso reservado a Administración.');
}

export function mayDelegate(role: Role, granted: Permission[], allowed = rolePermissions[role]) {
  if (granted.some((p) => !rolePermissions[role].includes(p) || !allowed.includes(p)))
    fail(403, 'Solo puedes delegar permisos autorizados para este equipo.');
}
