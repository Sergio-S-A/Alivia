import { validateState } from './model.mjs';

// Caller supplies institution-reviewed catalogs. No seeded actor or stock is copied.
export function operationState(catalog, operator, source) {
  if (!catalog || typeof catalog !== 'object' || !operator?.trim() || !source?.trim())
    throw new Error('Catálogo, operador y procedencia obligatorios.');
  for (const key of ['products', 'communes', 'ngos', 'warehouses', 'brigades', 'users'])
    if (!Array.isArray(catalog[key]) || !catalog[key].length)
      throw new Error(`Catálogo requerido: ${key}.`);
  const state = {
    schema: 2,
    simulatedOperations: false,
    activeEmergencyId: null,
    inventoryRevision: 0,
    memberships: [],
    admissions: [],
    invitations: [],
    centers: [],
    ngoMemberships: [],
    ngoAdmissions: [],
    ngoInvitations: [],
    loginAliases: [],
    brigadeMemberships: [],
    brigadeAdmissions: [],
    responderInvitations: [],
    supervisionAccesses: [],
    coordinationAccesses: [],
    caps: {},
    responses: {},
    commands: {},
    processedEvents: [],
    emergencies: [],
    requests: [],
    proposals: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    audit: [],
    reports: [],
    lots: [],
    graph: {
      nodes: [],
      edges: [],
      endpoints: {},
      source: 'Sin red vial operativa cargada',
      capturedAt: null,
    },
    provisioning: {
      operator,
      source,
      at: new Date().toISOString(),
      verification: 'DECLARADA_POR_OPERADOR',
    },
  };
  for (const key of ['products', 'communes', 'ngos', 'warehouses', 'brigades', 'users'])
    state[key] = structuredClone(catalog[key]);
  for (const key of ['products', 'communes', 'ngos', 'warehouses', 'brigades', 'users']) {
    const ids = new Set();
    for (const item of state[key]) {
      if (
        !item ||
        typeof item !== 'object' ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(item.id) ||
        ids.has(item.id) ||
        typeof item.name !== 'string' ||
        !item.name.trim()
      )
        throw new Error(`Identidad inválida en ${key}.`);
      ids.add(item.id);
    }
  }
  if (
    state.products.some(
      (p) => typeof p.unit !== 'string' || !p.unit.trim() || typeof p.expires !== 'boolean',
    )
  )
    throw new Error('Productos requieren unidad y regla de vencimiento.');
  const coordinates = (point) =>
    Array.isArray(point) &&
    point.length === 2 &&
    point.every(Number.isFinite) &&
    Math.abs(point[0]) <= 90 &&
    Math.abs(point[1]) <= 180;
  for (const item of [...state.communes, ...state.warehouses]) {
    if (
      !coordinates(item.position) ||
      !item.geography ||
      !coordinates(item.geography.position) ||
      !item.geography.source ||
      !item.geography.reference
    )
      throw new Error(
        'Cada punto operativo requiere coordenadas y procedencia declaradas por el operador.',
      );
  }
  if (
    state.warehouses.some((w) => !state.ngos.some((n) => n.id === w.ngoId)) ||
    state.ngos.some(
      (n) => !state.warehouses.some((w) => w.id === n.warehouseId && w.ngoId === n.id),
    )
  )
    throw new Error('Vínculos entre ONG y almacenes inválidos.');
  state.users = state.users.map((user) => {
    if (
      !['COM', 'ONG', 'BRI', 'DC'].includes(user.role) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)
    )
      throw new Error('Responsable con rol o correo inválido.');
    const { id, name, email, role, entityId } = user;
    return { id, name, email, role, entityId, active: true, authVersion: 0 };
  });
  if (!state.users.some((u) => u.role === 'DC'))
    throw new Error('Configura un responsable de supervisión.');
  validateState(state);
  return state;
}
