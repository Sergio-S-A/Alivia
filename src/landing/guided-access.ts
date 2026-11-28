import type { AccessType } from '../types';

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
