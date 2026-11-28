import type { AccessType } from '../types';

const options = [
  { code: 'aporte', accessType: 'ONG', label: 'Aportar recursos', hint: 'Accede con la cuenta de tu organización.' },
  { code: 'traslado', accessType: 'BRI', label: 'Trasladar ayuda', hint: 'Accede con la cuenta de tu brigada.' },
  { code: 'comunidad', accessType: 'COM', label: 'Acceder como representante', hint: 'Accede con la cuenta de tu comunidad.' },
] as const satisfies ReadonlyArray<{ code: string; accessType: AccessType; label: string; hint: string }>;

export const [contribute, transport, community] = options;

export function guidedAccess(search: string) {
  const code = new URLSearchParams(search).get('acceso');
  return options.find(option => option.code === code);
}
