import type { AccessType } from '../types';

const options = [
  { code: 'aporte', accessType: 'ONG', label: 'Aportar recursos', hint: 'Acceso para organizaciones.' },
  { code: 'traslado', accessType: 'BRI', label: 'Trasladar ayuda', hint: 'Acceso para brigadas.' },
  { code: 'comunidad', accessType: 'COM', label: 'Acceder como representante', hint: 'Solo representantes comunitarios verificados.' },
] as const satisfies ReadonlyArray<{ code: string; accessType: AccessType; label: string; hint: string }>;

export const [contribute, transport, community] = options;

export function guidedAccess(search: string) {
  const code = new URLSearchParams(search).get('acceso');
  return options.find(option => option.code === code);
}
