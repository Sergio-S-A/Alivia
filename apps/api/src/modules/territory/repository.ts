import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pointWithinGeometry } from '@alivia/contracts/territory-point.mjs';
import type { z } from 'zod';
import type { admission } from '@alivia/contracts/api';
import { fail, type PoolClient } from '../../infra/database.ts';

interface AreaRow {
  code: string;
  name: string;
  departmentCode?: string;
  provinceCode?: string;
  bounds: [number, number, number, number];
}

const catalog: {
  metadata: { version: string };
  departments: AreaRow[];
  provinces: AreaRow[];
  districts: AreaRow[];
} = JSON.parse(readFileSync(new URL('../../data/peru/catalog.json', import.meta.url), 'utf8'));

const departments = catalog.departments;
const provinces = catalog.provinces;
const districts = catalog.districts;
const departmentsByCode = new Map(departments.map((d) => [d.code, d]));
const provincesByCode = new Map(provinces.map((p) => [p.code, p]));
const districtsByCode = new Map(districts.map((d) => [d.code, d]));
const districtsByDepartment = new Map<string, AreaRow[]>();
for (const district of districts) {
  const deptCode = district.departmentCode ?? district.code.slice(0, 2);
  const bucket = districtsByDepartment.get(deptCode);
  if (bucket) bucket.push(district);
  else districtsByDepartment.set(deptCode, [district]);
}

export const peruBounds: [number, number, number, number] = departments.reduce(
  (acc, dept) => [
    Math.min(acc[0], dept.bounds[0]),
    Math.min(acc[1], dept.bounds[1]),
    Math.max(acc[2], dept.bounds[2]),
    Math.max(acc[3], dept.bounds[3]),
  ],
  [180, 90, -180, -90] as [number, number, number, number],
);

const normalizeSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const searchableDistricts = districts.map((district) => {
  const departmentCode = district.departmentCode ?? district.code.slice(0, 2);
  const department = departmentsByCode.get(departmentCode);
  const province = provincesByCode.get(district.provinceCode ?? '');
  const departmentName = department?.name ?? '';
  const provinceName = province?.name ?? '';
  return {
    entry: {
      countryCode: 'PE' as const,
      catalogVersion: catalog.metadata.version,
      departmentCode,
      departmentName,
      provinceCode: district.provinceCode ?? '',
      provinceName,
      districtCode: district.code,
      districtName: district.name,
      bounds: district.bounds,
      label: provinceName ? `${district.name}, ${provinceName}` : district.name,
    },
    normDistrict: normalizeSearch(district.name),
    normProvince: normalizeSearch(provinceName),
    normDepartment: normalizeSearch(departmentName),
    haystack: normalizeSearch(`${district.name} ${provinceName} ${departmentName}`),
  };
});

export function searchPeruTerritory(rawQuery = '', departmentFilter?: string) {
  const query = normalizeSearch(rawQuery);
  const parts = query ? query.split(/\s+/) : [];
  const dept = departmentFilter && departmentsByCode.has(departmentFilter) ? departmentFilter : '';
  const matches = searchableDistricts
    .filter((item) => {
      if (dept && item.entry.departmentCode !== dept) return false;
      if (!parts.length) return true;
      return parts.every((part) => item.haystack.includes(part));
    })
    .sort((a, b) => {
      if (query) {
        const aExact = a.normDistrict === query ? 0 : 1;
        const bExact = b.normDistrict === query ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aStarts = a.normDistrict.startsWith(query) ? 0 : 1;
        const bStarts = b.normDistrict.startsWith(query) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        const aProv =
          a.normProvince.startsWith(query) || a.normDepartment.startsWith(query) ? 0 : 1;
        const bProv =
          b.normProvince.startsWith(query) || b.normDepartment.startsWith(query) ? 0 : 1;
        if (aProv !== bProv) return aProv - bProv;
      }
      return (
        a.entry.districtName.localeCompare(b.entry.districtName, 'es') ||
        a.entry.departmentName.localeCompare(b.entry.departmentName, 'es')
      );
    })
    .slice(0, query ? 15 : dept ? 70 : 25)
    .map((item) => item.entry);
  return { version: catalog.metadata.version, items: matches };
}

type Geometry = Parameters<typeof pointWithinGeometry>[0];
const MAX_CACHED_DEPARTMENTS = 3;
const departmentGeometryCache = new Map<string, Record<string, { geometry: Geometry }>>();

function departmentFeatures(deptCode: string) {
  const cached = departmentGeometryCache.get(deptCode);
  if (cached) {
    departmentGeometryCache.delete(deptCode);
    departmentGeometryCache.set(deptCode, cached);
    return cached;
  }
  if (!departmentsByCode.has(deptCode)) return undefined;
  if (departmentGeometryCache.size >= MAX_CACHED_DEPARTMENTS) {
    const oldest = departmentGeometryCache.keys().next().value;
    if (oldest) departmentGeometryCache.delete(oldest);
  }
  const parsed = JSON.parse(
    gunzipSync(
      readFileSync(new URL(`../../data/peru/districts-${deptCode}.json.gz`, import.meta.url)),
    ).toString('utf8'),
  ) as Record<string, { geometry: Geometry }>;
  departmentGeometryCache.set(deptCode, parsed);
  return parsed;
}

function districtFeature(code: string) {
  return departmentFeatures(code.slice(0, 2))?.[code];
}

function withinBounds(
  bounds: [number, number, number, number],
  latitude: number,
  longitude: number,
) {
  const [west, south, east, north] = bounds;
  return longitude >= west && latitude >= south && longitude <= east && latitude <= north;
}

const BORDER_MARGIN_DEG = 0.05;

function withinExpandedBounds(
  bounds: [number, number, number, number],
  latitude: number,
  longitude: number,
  margin: number,
) {
  const [west, south, east, north] = bounds;
  return (
    longitude >= west - margin &&
    latitude >= south - margin &&
    longitude <= east + margin &&
    latitude <= north + margin
  );
}

export function isPointWithinDistrict(
  districtCode: string,
  latitude: number,
  longitude: number,
): boolean | null {
  const row = districtsByCode.get(districtCode);
  if (!row) return null;
  if (!withinBounds(row.bounds, latitude, longitude)) return false;
  const feature = districtFeature(districtCode);
  if (!feature) return null;
  return pointWithinGeometry(feature.geometry, [latitude, longitude]) === true;
}

export function locatePeruPoint(latitude: number, longitude: number) {
  if (!withinBounds(peruBounds, latitude, longitude)) {
    return { version: catalog.metadata.version, area: null };
  }
  for (const dept of departments) {
    if (!withinBounds(dept.bounds, latitude, longitude)) continue;
    const deptDistricts = districtsByDepartment.get(dept.code) ?? [];
    for (const row of deptDistricts) {
      if (!withinBounds(row.bounds, latitude, longitude)) continue;
      const feature = districtFeature(row.code);
      if (feature && pointWithinGeometry(feature.geometry, [latitude, longitude]) === true) {
        const province = provincesByCode.get(row.provinceCode ?? '');
        return {
          version: catalog.metadata.version,
          area: {
            countryCode: 'PE' as const,
            catalogVersion: catalog.metadata.version,
            departmentCode: dept.code,
            departmentName: dept.name,
            provinceCode: row.provinceCode ?? '',
            provinceName: province?.name ?? '',
            districtCode: row.code,
            districtName: row.name,
            bounds: row.bounds,
          },
        };
      }
    }
  }
  return { version: catalog.metadata.version, area: null };
}

export function territoryRows(level: 'departments' | 'provinces' | 'districts', parent?: string) {
  const items =
    level === 'departments'
      ? departments
      : level === 'provinces'
        ? provinces.filter((p) => p.departmentCode === parent)
        : districts.filter((d) => d.provinceCode === parent);
  return {
    version: catalog.metadata.version,
    items: [...items].sort((a, b) => a.name.localeCompare(b.name, 'es')),
  };
}

export function validateTerritory(
  area: z.output<typeof admission>['area'],
  point?: { latitude: number; longitude: number },
) {
  if (area.catalogVersion !== catalog.metadata.version)
    fail(409, 'Actualiza el catálogo territorial.');
  const row = districtsByCode.get(area.districtCode);
  if (!row || row.provinceCode !== area.provinceCode || row.departmentCode !== area.departmentCode)
    fail(422, 'Selecciona un departamento, provincia y distrito válidos del Perú.');
  if (point) checkDepartmentPoint(point, row);
  return row;
}

export function checkDepartmentPoint(
  point: { latitude: number; longitude: number },
  districtOrCode: AreaRow | string,
) {
  const row =
    typeof districtOrCode === 'string' ? districtsByCode.get(districtOrCode) : districtOrCode;
  if (!row) {
    checkPeruPoint(point);
    return;
  }
  const { latitude, longitude } = point;
  if (!withinBounds(peruBounds, latitude, longitude))
    fail(422, 'El punto confirmado queda fuera del territorio peruano.');

  const inside = (candidate: AreaRow) => {
    if (!withinBounds(candidate.bounds, latitude, longitude)) return false;
    const feature = districtFeature(candidate.code);
    return Boolean(
      feature && pointWithinGeometry(feature.geometry, [latitude, longitude]) === true,
    );
  };

  if (inside(row)) return;

  const deptCode = row.departmentCode ?? row.code.slice(0, 2);
  const dept = departmentsByCode.get(deptCode);
  if (dept && withinBounds(dept.bounds, latitude, longitude)) {
    const deptDistricts = districtsByDepartment.get(deptCode) ?? [];
    if (deptDistricts.some(inside)) return;
  }

  if (withinExpandedBounds(row.bounds, latitude, longitude, BORDER_MARGIN_DEG)) {
    checkPeruPoint(point);
    return;
  }

  checkPeruPoint(point);
  fail(
    422,
    'El punto marcado está demasiado lejos del distrito seleccionado. Ajusta el pin o elige el departamento correcto.',
  );
}

export function checkPeruPoint(
  point: { latitude: number; longitude: number },
  preferred?: AreaRow,
) {
  const { latitude, longitude } = point;
  if (!withinBounds(peruBounds, latitude, longitude))
    fail(422, 'El punto confirmado queda fuera del territorio peruano.');
  const inside = (row: AreaRow) => {
    if (!withinBounds(row.bounds, latitude, longitude)) return false;
    const feature = districtFeature(row.code);
    return Boolean(
      feature && pointWithinGeometry(feature.geometry, [latitude, longitude]) === true,
    );
  };
  if (preferred && inside(preferred)) return;
  for (const dept of departments) {
    if (!withinBounds(dept.bounds, latitude, longitude)) continue;
    const deptDistricts = districtsByDepartment.get(dept.code) ?? [];
    if (deptDistricts.some(inside)) return;
  }
  fail(422, 'El punto confirmado queda fuera del territorio peruano.');
}

interface Product {
  id: string;
  name: string;
  unit: string;
  category: string;
  expires: boolean;
}
const products: Product[] = [
  {
    id: 'kit-alimentario',
    name: 'Kit alimentario',
    unit: 'kit',
    category: 'Alimentación',
    expires: true,
  },
  {
    id: 'agua',
    name: 'Agua potable',
    unit: 'bidón de 20 L',
    category: 'Agua y saneamiento',
    expires: true,
  },
  { id: 'carpa', name: 'Carpa familiar', unit: 'unidad', category: 'Refugio', expires: false },
  { id: 'frazada', name: 'Frazada', unit: 'unidad', category: 'Abrigo', expires: false },
  { id: 'higiene', name: 'Kit de higiene', unit: 'kit', category: 'Higiene', expires: true },
  {
    id: 'linterna',
    name: 'Linterna con pilas',
    unit: 'unidad',
    category: 'Iluminación',
    expires: false,
  },
  {
    id: 'repelente',
    name: 'Repelente contra mosquitos',
    unit: 'frasco',
    category: 'Salud y dengue',
    expires: true,
  },
  {
    id: 'plastico',
    name: 'Plástico o calamina para techo',
    unit: 'pliego',
    category: 'Refugio',
    expires: false,
  },
  {
    id: 'botiquin',
    name: 'Botiquín básico',
    unit: 'unidad',
    category: 'Salud y dengue',
    expires: true,
  },
];

export async function seedCatalog(db: PoolClient) {
  await db.query(
    `INSERT INTO territory.departments SELECT code,name FROM jsonb_to_recordset($1) AS x(code text,name text)
    ON CONFLICT DO NOTHING`,
    [JSON.stringify(departments)],
  );
  await db.query(
    `INSERT INTO territory.provinces SELECT code,"departmentCode",name
    FROM jsonb_to_recordset($1) AS x(code text,"departmentCode" text,name text) ON CONFLICT DO NOTHING`,
    [JSON.stringify(provinces)],
  );
  await db.query(
    `INSERT INTO territory.districts SELECT code,"provinceCode",name
    FROM jsonb_to_recordset($1) AS x(code text,"provinceCode" text,name text) ON CONFLICT DO NOTHING`,
    [JSON.stringify(districts)],
  );
  await db.query(
    `INSERT INTO logistics.products SELECT id,name,unit,category,expires
    FROM jsonb_to_recordset($1) AS x(id text,name text,unit text,category text,expires boolean) ON CONFLICT DO NOTHING`,
    [JSON.stringify(products)],
  );
}
