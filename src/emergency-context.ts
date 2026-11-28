import type { Data, EmergencyScope, Request } from './types';
import { canNgo } from './ngo-permissions';

export const scopeLevels = ['COUNTRY', 'DEPARTMENT', 'PROVINCE', 'DISTRICT'] as const;
export const scopeLabels = { COUNTRY: 'Perú', DEPARTMENT: 'Departamento', PROVINCE: 'Provincia', DISTRICT: 'Distrito' };
export const informationLabels: Record<string, string> = { REPORTADA: 'Pendiente de contrastar', CONTRASTADA: 'Contrastada', ESTIMADA: 'Estimación declarada' };
export const emergencyContextDefault = (_path?: string) => 'all';
export function emergencyContextLabel(data: Data) {
  const value = data.workspace.emergencyContext ?? 'all';
  return ['open', 'all'].includes(value) ? 'Todas' : value === 'active' ? 'Emergencias en curso' : value === 'none' ? 'Sin emergencia asociada' : data.emergencies.find(e => e.id === value)?.name ?? 'Selección de emergencia';
}
export function hasEmergencyPicker(data: Data, path: string) {
  if (path === '/ong/dashboard' && !new URL(data.workspace.screen, 'http://workspace.local').searchParams.has('map') &&
    data.ngoAccessVersion && !canNgo(data, 'contributions') && !canNgo(data, 'deliveries')) return false;
  return Boolean(data.emergencyAccessVersion && !['ADMIN', 'PENDING'].includes(data.user.role) && /\/(dashboard|solicitudes|propuestas|asignaciones|despachos|recepciones|disponibles|mapa|brechas|entregas|informes)$/.test(path));
}
export function requestInContext(data: Data, request: Pick<Request, 'emergencyId'>) {
  if (!data.emergencyAccessVersion) return request.emergencyId == null || request.emergencyId === data.activeEmergencyId;
  const context = data.workspace.emergencyContext ?? data.emergencyContext ?? 'all';
  if (context === 'all' || context === 'open') return true;
  if (context === 'none') return request.emergencyId == null;
  if (context === 'active') return data.emergencies.some(e => e.id === request.emergencyId && e.state === 'ACTIVA');
  return request.emergencyId === context;
}
export function scopePayload(scope: EmergencyScope) {
  const depth = scopeLevels.indexOf(scope.level);
  return { level: scope.level, countryCode: 'PE', ...(depth > 0 ? { departmentCode: scope.departmentCode, catalogVersion: scope.catalogVersion } : {}), ...(depth > 1 ? { provinceCode: scope.provinceCode } : {}), ...(depth > 2 ? { districtCode: scope.districtCode } : {}) };
}
export function communityInScope(scope: EmergencyScope, area?: { countryCode: string; departmentCode: string; provinceCode: string; districtCode: string }) {
  if (!area) return scope.level === 'COUNTRY';
  const depth = scopeLevels.indexOf(scope.level);
  return area.countryCode === scope.countryCode && (['departmentCode', 'provinceCode', 'districtCode'] as const).slice(0, depth).every(k => scope[k] === area[k]);
}
export function scopeCovers(outer: EmergencyScope, inner?: EmergencyScope) {
  return Boolean(inner && scopeLevels.indexOf(outer.level) <= scopeLevels.indexOf(inner.level) && communityInScope(outer, { countryCode: inner.countryCode, departmentCode: inner.departmentCode ?? '', provinceCode: inner.provinceCode ?? '', districtCode: inner.districtCode ?? '' }));
}

export function emergencyLink(to: string) {
  if (!to.startsWith('/') || to.startsWith('//')) return to;
  const current = new URL(location.href), target = new URL(to, current);
  if (target.searchParams.get('emergency') === 'open') {
    target.searchParams.set('emergency', 'all');
    return target.pathname + target.search + target.hash;
  }
  const role = current.pathname.split('/')[1];
  if ((!current.searchParams.has('emergency') && !/\/(dashboard|solicitudes|propuestas|asignaciones|despachos|recepciones|disponibles|mapa|brechas|entregas|informes)(?:\/|$)/.test(current.pathname)) || target.searchParams.has('emergency') || target.pathname.split('/')[1] !== role || !/\/(dashboard|solicitudes|propuestas|asignaciones|despachos|recepciones|disponibles|mapa|brechas|entregas|informes)(?:\/|$)/.test(target.pathname)) return to;
  const context = current.searchParams.get('emergency') ?? emergencyContextDefault(current.pathname);
  target.searchParams.set('emergency', context === 'open' ? 'all' : context);
  return target.pathname + target.search + target.hash;
}
