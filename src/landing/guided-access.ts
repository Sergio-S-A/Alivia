import type { AccessType, Role } from '../types';

const options = [
  { code: 'aporte', accessType: 'ONG', title: 'Acceso · Organización', label: 'Aportar recursos', hint: 'Ingresa con la cuenta de tu organización.' },
  { code: 'traslado', accessType: 'BRI', title: 'Acceso · Brigada', label: 'Trasladar ayuda', hint: 'Ingresa con la cuenta de tu brigada.' },
  { code: 'comunidad', accessType: 'COM', title: 'Acceso · Comunidad', label: 'Acceder como representante', hint: 'Solo representantes comunitarios verificados.' },
] as const satisfies ReadonlyArray<{ code: string; accessType: AccessType; title: string; label: string; hint: string }>;

export const [contribute, transport, community] = options;

export function guidedAccess(search: string) {
  const code = new URLSearchParams(search).get('acceso');
  return options.find(option => option.code === code);
}

/**
 * Determines whether an existing session matches the role requested via `/login?acceso=...`.
 * - Plain `/login` (no `?acceso=`) matches any active session (standard resume behavior).
 * - Guided `/login?acceso=comunidad|aporte|traslado` only auto-resumes when the active
 *   session belongs to that same access type, preventing silent cross-role hijacking.
 */
export function sessionMatchesGuidedAccess(
  user: { role: Role; accessType?: AccessType | null } | null | undefined,
  search: string,
): boolean {
  if (!user) return false;
  const guidance = guidedAccess(search);
  if (!guidance) return true;
  return user.role === guidance.accessType || (user.role === 'PENDING' && user.accessType === guidance.accessType);
}
