export interface PeruDepartmentOption {
  code: string;
  name: string;
}

export const PERU_DEPARTMENTS: readonly PeruDepartmentOption[] = [
  { code: '01', name: 'Amazonas' },
  { code: '02', name: 'Áncash' },
  { code: '03', name: 'Apurímac' },
  { code: '04', name: 'Arequipa' },
  { code: '05', name: 'Ayacucho' },
  { code: '06', name: 'Cajamarca' },
  { code: '07', name: 'Callao' },
  { code: '08', name: 'Cusco' },
  { code: '09', name: 'Huancavelica' },
  { code: '10', name: 'Huánuco' },
  { code: '11', name: 'Ica' },
  { code: '12', name: 'Junín' },
  { code: '13', name: 'La Libertad' },
  { code: '14', name: 'Lambayeque' },
  { code: '15', name: 'Lima' },
  { code: '16', name: 'Loreto' },
  { code: '17', name: 'Madre de Dios' },
  { code: '18', name: 'Moquegua' },
  { code: '19', name: 'Pasco' },
  { code: '20', name: 'Piura' },
  { code: '21', name: 'Puno' },
  { code: '22', name: 'San Martín' },
  { code: '23', name: 'Tacna' },
  { code: '24', name: 'Tumbes' },
  { code: '25', name: 'Ucayali' },
];

const BY_CODE = new Map(PERU_DEPARTMENTS.map((item) => [item.code, item.name]));

const PLACE_LOWER_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);

function normalizePlace(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const BY_NAME = new Map(PERU_DEPARTMENTS.map((item) => [normalizePlace(item.name), item.name]));

function titleCasePlace(raw?: string | null) {
  const text = raw?.trim() ?? '';
  if (!text) return '';
  if (text !== text.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(text)) return text;
  return text
    .toLocaleLowerCase('es')
    .split(/\s+/)
    .map((word, idx) =>
      idx > 0 && PLACE_LOWER_WORDS.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase('es') + word.slice(1),
    )
    .join(' ');
}

function samePlace(a: string, b: string) {
  return Boolean(a && b && normalizePlace(a) === normalizePlace(b));
}

export function departmentLabel(code?: string | null, fallbackName?: string | null) {
  if (code && BY_CODE.has(code)) return BY_CODE.get(code)!;
  if (fallbackName) {
    const canonical = BY_NAME.get(normalizePlace(fallbackName));
    if (canonical) return canonical;
  }
  return fallbackName ?? '';
}

export function formatPeruTerritory(
  districtRaw?: string | null,
  provinceRaw?: string | null,
  departmentRaw?: string | null,
  hasCommunity = true,
): string {
  const district = districtRaw?.trim() ?? '';
  const province = provinceRaw?.trim() ?? '';
  const department = departmentRaw?.trim() ?? '';

  if (!hasCommunity) {
    if (province && department) {
      if (samePlace(province, department)) return `Provincia y Dpto. de ${department}`;
      return `Provincia de ${province} · ${department}`;
    }
    if (province) return `Provincia de ${province}`;
    if (department) return department;
    return '';
  }

  const unique: string[] = [];
  for (const part of [district, province, department]) {
    if (!part) continue;
    const existingIndex = unique.findIndex((item) => samePlace(item, part));
    if (existingIndex === -1) {
      unique.push(part);
    } else if (part !== unique[existingIndex] && /[áéíóúñÁÉÍÓÚÑ]/.test(part)) {
      unique[existingIndex] = part;
    }
  }
  if (unique.length === 0) return '';
  if (unique.length === 1) {
    if (district && department && samePlace(district, department)) {
      return `Distrito de ${unique[0]} · Dpto. ${unique[0]}`;
    }
    return district ? `Distrito de ${unique[0]}` : unique[0];
  }
  if (unique.length === 2) return `${unique[0]}, ${unique[1]}`;
  return `${unique[0]}, ${unique[1]} · ${unique[2]}`;
}

export function formatAreaLabel(
  area?: {
    districtName?: string | null;
    provinceName?: string | null;
    departmentCode?: string | null;
    departmentName?: string | null;
  } | null,
  fallback?: string | null,
): string {
  if (!area) return titleCasePlace(fallback) || fallback?.trim() || '';
  const district = titleCasePlace(area.districtName);
  const province = titleCasePlace(area.provinceName);
  const department = departmentLabel(area.departmentCode, titleCasePlace(area.departmentName));
  return formatPeruTerritory(district, province, department, true);
}
