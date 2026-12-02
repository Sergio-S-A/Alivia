import type { AccessType, Role } from '../types';

export const ADMIN_LOGIN_PATH = '/acceso-admin';

const options = [
  {
    code: 'aporte',
    accessType: 'ONG',
    title: 'Organización',
    label: 'Aportar recursos',
    hint: 'Ingresa con la cuenta de tu organización.',
  },
  {
    code: 'traslado',
    accessType: 'BRI',
    title: 'Brigada',
    label: 'Trasladar ayuda',
    hint: 'Ingresa con la cuenta de tu brigada.',
  },
  {
    code: 'comunidad',
    accessType: 'COM',
    title: 'Comunidad',
    label: 'Acceder como representante',
    hint: 'Acceso para representantes comunitarios.',
  },
] as const satisfies ReadonlyArray<{
  code: string;
  accessType: AccessType;
  title: string;
  label: string;
  hint: string;
}>;

const adminOption = {
  code: 'admin',
  accessType: 'ADMIN',
  title: 'Administración',
  label: 'Superadmin',
  hint: 'Acceso restringido con usuario y contraseña.',
} as const satisfies {
  code: string;
  accessType: AccessType;
  title: string;
  label: string;
  hint: string;
};

export const [contribute, transport, community] = options;

export function isLoginRoute(pathname: string) {
  return pathname === '/' || pathname === '/login' || pathname === ADMIN_LOGIN_PATH;
}

export function guidedAccess(search: string, pathname?: string) {
  if (pathname === ADMIN_LOGIN_PATH) return adminOption;
  const code = new URLSearchParams(search).get('acceso');
  if (code === adminOption.code) return adminOption;
  return options.find((option) => option.code === code);
}

/**
 * Determines whether an existing session matches the role requested via `/login?acceso=...`
 * or the discrete `/acceso-admin` route.
 * - Plain `/login` (no `?acceso=`) matches any active session (standard resume behavior).
 * - Guided `/login?acceso=comunidad|aporte|traslado` and `/acceso-admin` only auto-resume
 *   when the active session belongs to that same access type.
 */
export function sessionMatchesGuidedAccess(
  user: { role: Role; accessType?: AccessType | null } | null | undefined,
  search: string,
  pathname?: string,
): boolean {
  if (!user) return false;
  const guidance = guidedAccess(search, pathname);
  if (!guidance) return true;
  return (
    user.role === guidance.accessType ||
    (user.role === 'PENDING' && user.accessType === guidance.accessType)
  );
}
