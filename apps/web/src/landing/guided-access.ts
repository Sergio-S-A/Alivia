import type { AccessType, Role } from '../types';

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

export const [contribute, transport, community] = options;

export function isLoginRoute(pathname: string) {
  return pathname === '/login';
}

export function guidedAccess(search: string) {
  const code = new URLSearchParams(search).get('acceso');
  return options.find((option) => option.code === code);
}

/**
 * Login is universal across operational (including multi-role) and administrative accounts,
 * so any active session resumes directly into its home workspace.
 */
export function sessionMatchesGuidedAccess(
  user: { role: Role; accessType?: AccessType | null } | null | undefined,
  _search?: string,
  _pathname?: string,
): boolean {
  return Boolean(user);
}
