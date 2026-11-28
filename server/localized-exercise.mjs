import { fail } from './domain-core.mjs';
import { administrativeInput, districtGeometry } from './administrative-territory.mjs';
import { resolveEmergencyScope, scopeIncludesCommunity } from './emergency-access.mjs';
import { pointWithinGeometry } from '../shared/territory-point.mjs';

export function localizedExercise(d, body, scope, position) {
  if (!body.communityIds.length) fail('Selecciona al menos una comunidad.', 422, { communityIds: 'Elige las comunidades que participarán.' });
  if (!position) fail('Marca dónde ocurre el escenario.', 422, { 'location.position': 'Selecciona un punto en el mapa.' });
  const selected = body.communityIds.map(id => d.communes.find(c => c.id === id));
  const inputs = body.districts === undefined ? selected.map(c => c.administrativeArea && { level: 'DISTRICT', ...administrativeInput(c.administrativeArea) }) : body.districts;
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 50 || inputs.some(a => !a || a.level !== 'DISTRICT')) fail('Selecciona los distritos del escenario.', 422, { districts: 'Completa departamento, provincia y distrito.' });
  const districts = inputs.map(resolveEmergencyScope);
  if (body.districts && new Set(districts.map(a => a.districtCode)).size !== districts.length) fail('Hay distritos repetidos.', 422, { districts: 'Cada distrito debe aparecer una sola vez.' });
  const unique = [...new Map(districts.map(a => [a.districtCode, a])).values()];
  if (selected.some(c => !scopeIncludesCommunity(scope, c) || !unique.some(a => scopeIncludesCommunity(a, c)))) fail('Una comunidad queda fuera de los distritos seleccionados.', 422, { communityIds: 'Revisa los distritos y las comunidades elegidas.' });
  if (unique.some(a => !scopeIncludesCommunity(scope, { administrativeArea: a }))) fail('Los distritos no pertenecen al ámbito indicado.', 422, { districts: 'Revisa la selección territorial.' });
  if (!unique.some(a => pointWithinGeometry(districtGeometry(a.districtCode).features[0].geometry, position))) fail('El punto está fuera de los distritos seleccionados.', 422, { 'location.position': 'Revisa el punto o añade el distrito que corresponde.' });
  const first = unique[0], same = key => unique.every(a => a[key] === first[key]);
  const common = { level: 'COUNTRY', countryCode: 'PE' };
  if (same('departmentCode')) Object.assign(common, { level: 'DEPARTMENT', departmentCode: first.departmentCode, catalogVersion: first.catalogVersion });
  if (same('provinceCode')) Object.assign(common, { level: 'PROVINCE', provinceCode: first.provinceCode });
  if (unique.length === 1) Object.assign(common, { level: 'DISTRICT', districtCode: first.districtCode });
  return { registrationVersion: 3, districts: unique, scope: resolveEmergencyScope(common) };
}
