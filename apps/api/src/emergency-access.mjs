import { fail } from './domain-core.mjs';
import { administrativeList, administrativeMetadata } from './administrative-territory.mjs';

export const coordinationTables = ['coordinationAccesses'];
export const scopeLevels = ['COUNTRY', 'DEPARTMENT', 'PROVINCE', 'DISTRICT'];
const codes = ['departmentCode', 'provinceCode', 'districtCode'];
export const hazardTypes = {
  SISMO: 'Sismo',
  INUNDACION: 'Inundación',
  INCENDIO: 'Incendio',
  MOVIMIENTO_MASA: 'Derrumbe o deslizamiento',
  OTRO: 'Otro peligro',
};

export function initializeEmergencyAccess(d) {
  d.coordinationAccesses ??= [];
  if (d.communityAccessVersion) d.emergencyAccessVersion = 1;
}

export function scopeInput(scope) {
  return Object.fromEntries(
    ['level', 'countryCode', 'departmentCode', 'provinceCode', 'districtCode', 'catalogVersion']
      .filter((k) => scope?.[k] !== undefined)
      .map((k) => [k, scope[k]]),
  );
}

export function resolveEmergencyScope(value) {
  const allowed = ['level', 'countryCode', ...codes, 'catalogVersion'];
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k)) ||
    !scopeLevels.includes(value.level) ||
    value.countryCode !== 'PE'
  )
    fail('Selecciona un ámbito territorial válido.', 422, {
      scope: 'Elige país, departamento, provincia o distrito.',
    });
  const depth = scopeLevels.indexOf(value.level);
  if (codes.slice(depth).some((k) => value[k]))
    fail('El ámbito contiene niveles que no corresponden a su selección.', 422, {
      scope: 'Revisa el nivel territorial.',
    });
  if (!depth) {
    const bounds = administrativeList('departments').items.map((r) => r.bounds);
    return {
      level: 'COUNTRY',
      countryCode: 'PE',
      label: 'Perú',
      bounds: [
        Math.min(...bounds.map((b) => b[0])),
        Math.min(...bounds.map((b) => b[1])),
        Math.max(...bounds.map((b) => b[2])),
        Math.max(...bounds.map((b) => b[3])),
      ],
    };
  }
  if (value.catalogVersion !== administrativeMetadata.version)
    fail('El catálogo territorial cambió. Actualiza y confirma el ámbito.', 409, {
      scope: 'Confirma el catálogo vigente.',
    });
  const levels = ['departments', 'provinces', 'districts'],
    names = [];
  const resolved = {
    level: value.level,
    countryCode: 'PE',
    catalogVersion: administrativeMetadata.version,
  };
  for (let i = 0; i < depth; i++) {
    const row = administrativeList(levels[i], i ? value[codes[i - 1]] : undefined).items.find(
      (row) => row.code === value[codes[i]],
    );
    if (!row)
      fail('La selección territorial no corresponde al nivel anterior.', 422, {
        scope: 'Selecciona una combinación territorial válida.',
      });
    resolved[codes[i]] = row.code;
    resolved[['departmentName', 'provinceName', 'districtName'][i]] = row.name;
    resolved.bounds = row.bounds;
    names.push(row.name);
  }
  resolved.label = names.reverse().join(' · ');
  return resolved;
}

export function scopeContains(outer, inner) {
  if (!outer || !inner || outer.countryCode !== inner.countryCode) return false;
  const depth = scopeLevels.indexOf(outer.level),
    inside = scopeLevels.indexOf(inner.level);
  return depth >= 0 && inside >= depth && codes.slice(0, depth).every((k) => outer[k] === inner[k]);
}

export function scopeIncludesCommunity(scope, community) {
  if (!scope) return true; // Legacy events have no invented geographical authority.
  if (scope.level === 'COUNTRY')
    return (
      !community.administrativeArea ||
      community.administrativeArea.countryCode === scope.countryCode
    );
  return Boolean(
    community.administrativeArea &&
    scopeContains(scope, { ...community.administrativeArea, level: 'DISTRICT' }),
  );
}

export function emergencyIncludesCommunity(emergency, community) {
  if (emergency.registrationVersion === 3)
    return (
      emergency.communityIds?.includes(community.id) === true &&
      emergency.districts?.some((a) => scopeIncludesCommunity(a, community)) === true
    );
  return (
    scopeIncludesCommunity(emergency.scope, community) &&
    (!emergency.communityIds?.length || emergency.communityIds.includes(community.id))
  );
}

export function activeSupervisor(d, userId) {
  const person = d.users.find((u) => u.id === userId && u.active);
  return Boolean(
    person &&
    (d.responderAccessVersion
      ? d.supervisionAccesses?.some((a) => a.userId === userId && a.active)
      : person.role === 'DC'),
  );
}

export function coordinationAccess(d, userId) {
  return d.coordinationAccesses?.find(
    (a) => a.userId === userId && a.active && activeSupervisor(d, userId),
  );
}

export function canCoordinate(_data, _user, _emergency) {
  return false; // Historical grants remain archived; DC is read-only.
}

export function canManageSimulation(d, user, emergency) {
  return Boolean(
    d.trainingWorkspace === true && user?.role === 'ADMIN' && emergency?.simulation === true,
  );
}

export function validateEmergencyAccess(d) {
  if (!d.emergencyAccessVersion) return;
  const rows = d.coordinationAccesses ?? [];
  if (
    new Set(rows.map((a) => a.id)).size !== rows.length ||
    new Set(rows.map((a) => a.userId)).size !== rows.length
  )
    fail('Autorización de coordinación duplicada.', 500);
  for (const a of rows) {
    if (
      !d.users.some((u) => u.id === a.userId) ||
      !Number.isSafeInteger(a.version) ||
      a.version < 1 ||
      typeof a.active !== 'boolean' ||
      !scopeLevels.includes(a.scope?.level) ||
      a.scope.countryCode !== 'PE'
    )
      fail('Autorización de coordinación inválida.', 500);
  }
  for (const e of d.emergencies) {
    if (![1, 2, 3].includes(e.registrationVersion)) continue;
    const authorValid =
      e.registrationVersion === 1
        ? d.users.some((u) => u.id === e.coordinator?.userId)
        : d.trainingWorkspace === true &&
          e.simulation === true &&
          d.users.some((u) => u.id === e.registeredBy?.id && u.identityType === 'ADMIN');
    if (
      !authorValid ||
      !Object.hasOwn(hazardTypes, e.hazardType) ||
      !scopeLevels.includes(e.scope?.level) ||
      !e.location?.reference?.trim() ||
      !e.source?.reference?.trim() ||
      !Number.isSafeInteger(e.version) ||
      e.version < 1 ||
      !['REPORTADA', 'CONTRASTADA', 'ESTIMADA'].includes(e.informationStatus) ||
      !Array.isArray(e.communityIds) ||
      new Set(e.communityIds).size !== e.communityIds.length ||
      e.communityIds.some((id) => !d.communes.some((c) => c.id === id))
    )
      fail('Registro de emergencia inválido.', 500);
    if (
      e.location.position &&
      (!Array.isArray(e.location.position) ||
        e.location.position.length !== 2 ||
        !e.location.position.every(Number.isFinite) ||
        Math.abs(e.location.position[0]) > 90 ||
        Math.abs(e.location.position[1]) > 180)
    )
      fail('Ubicación de emergencia inválida.', 500);
    if (
      e.registrationVersion === 3 &&
      (!e.location.position ||
        !e.communityIds.length ||
        !Array.isArray(e.districts) ||
        !e.districts.length ||
        e.districts.some((a) => a.level !== 'DISTRICT' || !a.districtCode) ||
        new Set(e.districts.map((a) => a.districtCode)).size !== e.districts.length)
    )
      fail('Registro localizado de ejercicio inválido.', 500);
  }
}

export function emergencyView(d, user) {
  if (!d.emergencyAccessVersion) return {};
  return {
    emergencyAccessVersion: 1,
    hazardTypes,
    trainingWorkspace: d.trainingWorkspace === true,
    coordinationAccesses: [],
    coordinatorCandidates: [],
    emergencies:
      user.role === 'PENDING'
        ? []
        : d.emergencies
            .filter(
              (e) =>
                user.role !== 'COM' ||
                emergencyIncludesCommunity(
                  e,
                  d.communes.find((c) => c.id === user.entityId) ?? {},
                ) ||
                d.requests.some((r) => r.emergencyId === e.id && r.communeId === user.entityId),
            )
            .map((e) => ({
              ...e,
              canCoordinate: false,
              canManageSimulation: canManageSimulation(d, user, e),
            })),
  };
}
