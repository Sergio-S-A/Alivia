import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fail } from './domain-core.mjs';
import { pointWithinGeometry } from '@alivia/contracts/territory-point.mjs';
import { PIURA_DEPARTMENT_CODE } from '@alivia/contracts/territory-scope.mjs';

const catalog = JSON.parse(
  readFileSync(new URL('./data/peru/catalog.json', import.meta.url), 'utf8'),
);
const departments = new Map(catalog.departments.map((row) => [row.code, row]));
const provinces = new Map(catalog.provinces.map((row) => [row.code, row]));
const districts = new Map(catalog.districts.map((row) => [row.code, row]));
const geometryCache = new Map();
const sortNames = (rows) => rows.slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));

export const administrativeMetadata = Object.fromEntries(
  [
    'version',
    'country',
    'publisher',
    'edition',
    'capturedAt',
    'portal',
    'referenceOnly',
    'limitation',
    'counts',
  ].map((key) => [key, catalog.metadata[key]]),
);

export function administrativeList(level, parent) {
  if (level === 'departments')
    return { metadata: administrativeMetadata, items: sortNames(catalog.departments) };
  if (level === 'provinces' && departments.has(parent))
    return {
      version: administrativeMetadata.version,
      items: sortNames(catalog.provinces.filter((row) => row.departmentCode === parent)),
    };
  if (level === 'districts' && provinces.has(parent))
    return {
      version: administrativeMetadata.version,
      items: sortNames(catalog.districts.filter((row) => row.provinceCode === parent)),
    };
  fail('Ámbito territorial no disponible.', 404);
}

export function districtGeometry(code) {
  const district = districts.get(code);
  if (!district) fail('Distrito no disponible.', 404);
  const key = district.departmentCode;
  if (key !== PIURA_DEPARTMENT_CODE)
    fail('La geometría distrital está disponible para la región Piura.', 404);
  if (!geometryCache.has(key)) {
    if (geometryCache.size >= 3) geometryCache.delete(geometryCache.keys().next().value);
    const contents = gunzipSync(
      readFileSync(new URL(`./data/peru/districts-${key}.json.gz`, import.meta.url)),
    );
    geometryCache.set(key, JSON.parse(contents));
  }
  const feature = geometryCache.get(key)[code];
  if (!feature) fail('El distrito no tiene geometría disponible en esta edición.', 404);
  return {
    type: 'FeatureCollection',
    features: [feature],
    bbox: district.bounds,
    metadata: administrativeMetadata,
  };
}

function pointInDistrict(code, position) {
  const geometry = districtGeometry(code).features[0].geometry;
  const within = pointWithinGeometry(geometry, position);
  if (within === null) fail('El distrito no tiene un límite de referencia disponible.', 404);
  return within;
}

export function resolveAdministrativeArea(value, position) {
  const allowed = [
    'countryCode',
    'departmentCode',
    'provinceCode',
    'districtCode',
    'catalogVersion',
  ];
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    fail('Selecciona departamento, provincia y distrito.', 422, {
      administrativeArea: 'Completa la ubicación territorial.',
    });
  if (value.catalogVersion !== administrativeMetadata.version)
    fail('El catálogo territorial cambió. Actualiza y confirma la selección.', 409, {
      administrativeArea: 'Confirma la selección con el catálogo vigente de la aplicación.',
    });
  const department = departments.get(value.departmentCode),
    province = provinces.get(value.provinceCode),
    district = districts.get(value.districtCode);
  if (
    value.countryCode !== 'PE' ||
    !department ||
    !province ||
    !district ||
    province.departmentCode !== department.code ||
    district.provinceCode !== province.code
  )
    fail('La provincia o distrito no pertenece a la selección anterior.', 422, {
      administrativeArea: 'Selecciona una combinación territorial válida.',
    });
  return {
    countryCode: 'PE',
    departmentCode: department.code,
    provinceCode: province.code,
    districtCode: district.code,
    countryName: 'Perú',
    departmentName: department.name,
    provinceName: province.name,
    districtName: district.name,
    catalogVersion: administrativeMetadata.version,
    referenceEdition: administrativeMetadata.edition,
    bounds: district.bounds,
    ...(position && department.code === PIURA_DEPARTMENT_CODE
      ? { pointWithinReference: pointInDistrict(district.code, position) }
      : {}),
  };
}

export function resolveEnrollmentArea(value, position) {
  if (value?.departmentCode !== PIURA_DEPARTMENT_CODE) {
    fail('Las altas operativas están habilitadas en la región Piura.', 422, {
      administrativeArea: 'Selecciona una provincia y un distrito de Piura.',
    });
  }
  const area = resolveAdministrativeArea(value, position);
  if (position && area.pointWithinReference === false) {
    const [lat, lon] = position;
    const insidePiura = [...districts.values()].some((district) => {
      if (district.departmentCode !== PIURA_DEPARTMENT_CODE || district.code === area.districtCode)
        return false;
      const [west, south, east, north] = district.bounds;
      return (
        lon >= west &&
        lon <= east &&
        lat >= south &&
        lat <= north &&
        pointInDistrict(district.code, position)
      );
    });
    if (!insidePiura)
      fail('El punto confirmado queda fuera de la región Piura.', 422, {
        position: 'Marca una ubicación dentro de Piura.',
      });
  }
  return area;
}

export function administrativeInput(area) {
  return area
    ? Object.fromEntries(
        ['countryCode', 'departmentCode', 'provinceCode', 'districtCode', 'catalogVersion'].map(
          (key) => [key, area[key]],
        ),
      )
    : undefined;
}
