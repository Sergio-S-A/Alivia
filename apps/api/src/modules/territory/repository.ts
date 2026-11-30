import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { PIURA_DEPARTMENT_CODE } from '@alivia/contracts/territory-scope.mjs';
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
const departments = catalog.departments.filter((row) => row.code === PIURA_DEPARTMENT_CODE);
const provinces = catalog.provinces.filter((row) => row.departmentCode === PIURA_DEPARTMENT_CODE);
const districts = catalog.districts.filter((row) => row.departmentCode === PIURA_DEPARTMENT_CODE);
const districtsByCode = new Map(districts.map((d) => [d.code, d]));
type Geometry = Parameters<typeof pointWithinGeometry>[0];
let features: Record<string, { geometry: Geometry }> | undefined;
const geometryCache = new Map<string, Buffer>();

function districtFeature(code: string) {
  features ??= JSON.parse(
    gunzipSync(
      readFileSync(new URL('../../data/peru/districts-20.json.gz', import.meta.url)),
    ).toString('utf8'),
  );
  return features?.[code];
}

export function districtCollection(code: string) {
  const district = districtsByCode.get(code);
  if (!district) fail(404, 'Distrito no disponible.');
  const feature = districtFeature(code);
  if (!feature) fail(404, 'Geometría distrital no disponible.');
  return {
    type: 'FeatureCollection',
    features: [feature],
    bbox: district.bounds,
    metadata: catalog.metadata,
  };
}

export function compressedDistrict(code: string) {
  const cached = geometryCache.get(code);
  if (cached) return cached;
  const zipped = gzipSync(JSON.stringify(districtCollection(code)));
  if (geometryCache.size >= 16) geometryCache.delete(geometryCache.keys().next().value!);
  geometryCache.set(code, zipped);
  return zipped;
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
  if (!row || row.provinceCode !== area.provinceCode)
    fail(422, 'Selecciona una provincia y distrito de Piura.');
  if (point) checkPiuraPoint(point, row);
  return row;
}

export function checkPiuraPoint(
  point: { latitude: number; longitude: number },
  preferred?: AreaRow,
) {
  const { latitude, longitude } = point;
  const inside = (row: AreaRow) => {
    const [west, south, east, north] = row.bounds;
    if (longitude < west || latitude < south || longitude > east || latitude > north) return false;
    const feature = districtFeature(row.code);
    return feature && pointWithinGeometry(feature.geometry, [latitude, longitude]) === true;
  };
  if (!(preferred && inside(preferred)) && !districts.some(inside))
    fail(422, 'El punto confirmado queda fuera de Piura.');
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
