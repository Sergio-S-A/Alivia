import type { Data } from './types';

export interface AccountResponsibility {
  key: string;
  name: string;
  role: string;
  to: string;
  otherMembers: number;
}

export function accountResponsibilities(
  data: Pick<Data, 'team' | 'ngoTeam' | 'brigadeTeam' | 'communes' | 'ngos' | 'brigades'>,
  userId: string,
): AccountResponsibility[] {
  return [
    ...(data.team ?? [])
      .filter(
        (m) =>
          m.userId === userId &&
          m.active &&
          m.role === 'REPRESENTATIVE' &&
          data.communes.find((c) => c.id === m.communeId)?.active !== false,
      )
      .map((m) => ({
        key: `COM:${m.communeId}`,
        name: data.communes.find((c) => c.id === m.communeId)?.name ?? m.communeName ?? 'Comunidad',
        role: 'Representante',
        to: '/admin/comunidades?tab=registered',
        otherMembers: (data.team ?? []).filter(
          (o) => o.communeId === m.communeId && o.active && o.userId !== userId,
        ).length,
      })),
    ...(data.ngoTeam ?? [])
      .filter(
        (m) =>
          m.userId === userId &&
          m.active &&
          m.role === 'RESPONSIBLE' &&
          data.ngos.find((n) => n.id === m.ngoId)?.active !== false,
      )
      .map((m) => ({
        key: `ONG:${m.ngoId}`,
        name: data.ngos.find((n) => n.id === m.ngoId)?.name ?? m.ngoName ?? 'ONG',
        role: 'Responsable de ONG',
        to: '/admin/ong?tab=registered',
        otherMembers: (data.ngoTeam ?? []).filter(
          (o) => o.ngoId === m.ngoId && o.active && o.userId !== userId,
        ).length,
      })),
    ...(data.brigadeTeam ?? [])
      .filter(
        (m) =>
          m.userId === userId &&
          m.active &&
          m.role === 'RESPONSIBLE' &&
          data.brigades.find((b) => b.id === m.brigadeId)?.active !== false,
      )
      .map((m) => ({
        key: `BRI:${m.brigadeId}`,
        name: data.brigades.find((b) => b.id === m.brigadeId)?.name ?? m.brigadeName ?? 'Brigada',
        role: 'Responsable de brigada',
        to: '/admin/brigadas?tab=registered',
        otherMembers: (data.brigadeTeam ?? []).filter(
          (o) => o.brigadeId === m.brigadeId && o.active && o.userId !== userId,
        ).length,
      })),
  ];
}
