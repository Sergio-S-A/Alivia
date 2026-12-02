import { randomBytes } from 'node:crypto';
import { tokenDigest } from './communities.mjs';
import { id, now } from './domain-core.mjs';
import { products } from './config.mjs';
import { validateState } from './model.mjs';
import { addLoginAlias, normalizeUsername, validUsername } from './identity-access.mjs';

function emptyState(user, bootstrap) {
  return {
    schema: 3,
    communityAccessVersion: 1,
    emergencyAccessVersion: 1,
    simulatedOperations: false,
    activeEmergencyId: null,
    inventoryRevision: 0,
    products: structuredClone(products),
    users: [user],
    communes: [],
    ngos: [],
    warehouses: [],
    brigades: [],
    lots: [],
    emergencies: [],
    requests: [],
    proposals: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    audit: [],
    reports: [],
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
    graph: {
      nodes: [],
      edges: [],
      endpoints: {},
      source: 'Sin red vial operativa cargada',
      capturedAt: null,
    },
    bootstrap,
  };
}

export function cleanState(adminEmail) {
  if (
    typeof adminEmail !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) ||
    adminEmail.length > 254
  )
    throw new Error('Correo inicial válido obligatorio.');
  const token = randomBytes(32).toString('hex'),
    userId = id();
  const state = emptyState(
    {
      id: userId,
      name: 'Superadministrador',
      email: adminEmail.trim().toLowerCase(),
      role: 'ADMIN',
      entityId: null,
      active: false,
      authVersion: 0,
    },
    {
      userId,
      email: adminEmail.trim().toLowerCase(),
      tokenHash: tokenDigest(token),
      createdAt: now(),
      expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    },
  );
  validateState(state);
  return { state, token };
}

export function cleanUsernameState(value, { trainingWorkspace = false } = {}) {
  const username = normalizeUsername(value);
  if (!validUsername(username))
    throw new Error(
      'Usuario inicial inválido. Usa de 3 a 32 caracteres: letras sin tildes, números, punto, guion o guion bajo.',
    );
  const token = randomBytes(32).toString('hex'),
    userId = id();
  const user = {
    id: userId,
    name: 'Superadministrador',
    role: 'ADMIN',
    entityId: null,
    active: false,
    authVersion: 0,
    identityVersion: 1,
    identityType: 'ADMIN',
    accountState: 'SUSPENDED',
    accountVersion: 1,
  };
  const state = emptyState(user, {
    userId,
    username,
    accessType: 'ADMIN',
    tokenHash: tokenDigest(token),
    createdAt: now(),
    expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
  });
  Object.assign(state, {
    schema: 7,
    trainingWorkspace: trainingWorkspace === true,
    identityAccessVersion: 1,
    administrativeAccessVersion: 1,
    operationId: id(),
  });
  addLoginAlias(state, user, 'ADMIN', username);
  validateState(state);
  return { state, token };
}
