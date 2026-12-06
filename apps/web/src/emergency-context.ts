import type { Data, Request } from './types';

export function requestInContext(data: Data, request: Pick<Request, 'emergencyId'>) {
  if (!data.emergencyAccessVersion)
    return request.emergencyId == null || request.emergencyId === data.activeEmergencyId;
  const context = data.workspace.emergencyContext ?? data.emergencyContext ?? 'all';
  if (context === 'all' || context === 'open') return true;
  if (context === 'none') return request.emergencyId == null;
  if (context === 'active')
    return data.emergencies.some((e) => e.id === request.emergencyId && e.state === 'ACTIVA');
  return request.emergencyId === context;
}

export function emergencyLink(to: string) {
  if (!to.startsWith('/') || to.startsWith('//')) return to;
  const target = new URL(to, location.href);
  if (target.searchParams.has('emergency')) {
    target.searchParams.delete('emergency');
    return target.pathname + target.search + target.hash;
  }
  return to;
}
