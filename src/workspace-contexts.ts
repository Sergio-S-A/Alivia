import type { Data, Role } from './types';

export interface WorkspaceContextOption {
  value: string;
  role: Role;
  shortRole: string;
  entityName: string;
  name: string;
  type: 'SWITCH_COMMUNITY' | 'SWITCH_BRIGADE' | 'SWITCH_SUPERVISION' | 'SWITCH_NGO';
  payload: Record<string, string>;
}

export function workspaceContexts(data: Data): WorkspaceContextOption[] {
  const user = data.user;
  return [
    ...(data.memberships ?? []).map(m => ({
      value: `COM:${m.communeId}`,
      role: 'COM' as const,
      shortRole: 'Comunidad',
      entityName: m.communeName ?? 'Comunidad',
      name: `Comunidad · ${m.communeName ?? 'Comunidad'}`,
      type: 'SWITCH_COMMUNITY' as const,
      payload: { communeId: m.communeId },
    })),
    ...(data.ngoMemberships ?? []).map(m => ({
      value: `ONG:${m.ngoId}`,
      role: 'ONG' as const,
      shortRole: 'ONG',
      entityName: m.ngoName ?? 'ONG',
      name: `ONG · ${m.ngoName ?? 'ONG'}`,
      type: 'SWITCH_NGO' as const,
      payload: { ngoId: m.ngoId },
    })),
    ...(data.brigadeMemberships ?? []).map(m => ({
      value: `BRI:${m.brigadeId}`,
      role: 'BRI' as const,
      shortRole: 'Brigada',
      entityName: m.brigadeName ?? 'Brigada',
      name: `Brigada · ${m.brigadeName ?? 'Brigada'}`,
      type: 'SWITCH_BRIGADE' as const,
      payload: { brigadeId: m.brigadeId },
    })),
    ...(data.supervisionAccesses ?? [])
      .filter(a => a.userId === user.id && a.active)
      .map(() => ({
        value: 'DC:null',
        role: 'DC' as const,
        shortRole: 'Defensa Civil',
        entityName: 'Defensa Civil',
        name: 'Defensa Civil',
        type: 'SWITCH_SUPERVISION' as const,
        payload: {},
      })),
  ];
}

export interface RoleActivationLink {
  role: 'COM' | 'ONG' | 'BRI';
  label: string;
  to: string;
}

export function roleActivationLinks(data: Data): RoleActivationLink[] {
  if (!data.identityAccessVersion) return [];
  const role = data.user.role;
  const links: RoleActivationLink[] = [];
  const hasCom = (data.memberships?.length ?? 0) > 0;
  const hasOng = (data.ngoMemberships?.length ?? 0) > 0;
  const hasBri = (data.brigadeMemberships?.length ?? 0) > 0;

  if (role === 'COM') {
    if (!hasOng && data.ngoAccessVersion) links.push({ role: 'ONG', label: 'Activar acceso de ONG', to: '/comuna/ong-alta' });
    if (!hasBri && data.responderAccessVersion) links.push({ role: 'BRI', label: 'Activar acceso de brigada', to: '/comuna/brigada-alta' });
  } else if (role === 'ONG') {
    if (!hasCom && data.communityAccessVersion) links.push({ role: 'COM', label: 'Activar acceso de comunidad', to: '/ong/comunidad-alta' });
    if (!hasBri && data.responderAccessVersion) links.push({ role: 'BRI', label: 'Activar acceso de brigada', to: '/ong/brigada-alta' });
  } else if (role === 'BRI') {
    if (!hasCom && data.communityAccessVersion) links.push({ role: 'COM', label: 'Activar acceso de comunidad', to: '/brigada/comunidad-alta' });
    if (!hasOng && data.ngoAccessVersion) links.push({ role: 'ONG', label: 'Activar acceso de ONG', to: '/brigada/ong-alta' });
  }
  return links;
}
