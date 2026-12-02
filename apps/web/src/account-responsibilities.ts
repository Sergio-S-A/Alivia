import type { Data } from './types';

export function accountResponsibilities(
  data: Pick<Data, 'team' | 'ngoTeam' | 'brigadeTeam' | 'communes' | 'ngos' | 'brigades'>,
  userId: string,
) {
  return [
    ...(data.team ?? [])
      .filter((m) => m.userId === userId && m.active && m.role === 'REPRESENTATIVE')
      .map((m) => ({
        key: `COM:${m.communeId}`,
        name: data.communes.find((c) => c.id === m.communeId)?.name ?? m.communeName ?? 'Comunidad',
        role: 'Representante',
        to: '/admin/comunidades?tab=registered',
      })),
    ...(data.ngoTeam ?? [])
      .filter((m) => m.userId === userId && m.active && m.role === 'RESPONSIBLE')
      .map((m) => ({
        key: `ONG:${m.ngoId}`,
        name: data.ngos.find((n) => n.id === m.ngoId)?.name ?? m.ngoName ?? 'ONG',
        role: 'Responsable de ONG',
        to: '/admin/ong?tab=registered',
      })),
    ...(data.brigadeTeam ?? [])
      .filter((m) => m.userId === userId && m.active && m.role === 'RESPONSIBLE')
      .map((m) => ({
        key: `BRI:${m.brigadeId}`,
        name: data.brigades.find((b) => b.id === m.brigadeId)?.name ?? m.brigadeName ?? 'Brigada',
        role: 'Responsable de brigada',
        to: '/admin/brigadas?tab=registered',
      })),
  ];
}
