import type { AdministrativeArea, EmergencyScope } from './types';

export function exerciseScope(areas: AdministrativeArea[]): EmergencyScope {
  const first = areas[0],
    scope: EmergencyScope = { level: 'COUNTRY', countryCode: 'PE' };
  if (!first || areas.some((a) => !a.districtCode)) return scope;
  const same = (key: 'departmentCode' | 'provinceCode') =>
    areas.every((a) => a[key] === first[key]);
  if (same('departmentCode'))
    Object.assign(scope, {
      level: 'DEPARTMENT',
      departmentCode: first.departmentCode,
      catalogVersion: first.catalogVersion,
    });
  if (same('provinceCode'))
    Object.assign(scope, { level: 'PROVINCE', provinceCode: first.provinceCode });
  if (areas.length === 1)
    Object.assign(scope, { level: 'DISTRICT', districtCode: first.districtCode });
  return scope;
}
