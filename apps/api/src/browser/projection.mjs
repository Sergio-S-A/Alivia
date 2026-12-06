import { assignmentReservesStock } from '@alivia/contracts/assignment-state.mjs';
import { assessmentMethod } from '../assessments.mjs';
import { centerFunctions } from '../center-functions.mjs';
import { communityActor, isOpenRequest } from '../community-access.mjs';
import {
  balance,
  custodyLines,
  effectiveCommitment,
  eligibleLot,
  publicUser,
  stock,
  sum,
  withCommunityAssessment,
  withRequestAssessment,
} from '../domain-core.mjs';
import { identityActor, identityEnabled, publicIdentity } from '../identity-access.mjs';
import { ngoActor } from '../ngo-access.mjs';
import { eligibleBrigade, responderActor } from '../responder-access.mjs';
import { shortestRoadRoute } from '../road-routing.mjs';
import { cachedRoadRoute } from '../route-service.mjs';

function availablePickup(d, assignment) {
  const dispatch = d.dispatches.find((x) => x.assignmentId === assignment.id);
  return (
    (assignment.state === 'RESERVADA' && Boolean(assignment.preparedAt)) ||
    (assignment.state === 'SALIDA_AUTORIZADA' &&
      ['AUTORIZADO', 'INTERRUMPIDO'].includes(dispatch?.state) &&
      !dispatch.withdrawnAt &&
      !dispatch.acceptedAt)
  );
}

function reservationIssues(d, assignment) {
  if (!assignmentReservesStock(assignment)) return [];
  return assignment.lines.flatMap((line) =>
    line.allocations
      .filter((a) => a.quantity > (a.released ?? 0))
      .flatMap((a) => {
        const lot = d.lots.find((l) => l.id === a.lotId);
        return !eligibleLot(lot) || lot.physical < lot.reserved
          ? [
              {
                lotId: a.lotId,
                productId: line.productId,
                quantity: a.quantity - (a.released ?? 0),
                condition: lot?.condition ?? 'SIN_DATOS',
                expiry: lot?.expiry ?? null,
              },
            ]
          : [];
      }),
  );
}

function communityView(d, user) {
  const ownMemberships = d.memberships
    .filter(
      (m) =>
        m.userId === user.id &&
        m.active &&
        d.communes.some((c) => c.id === m.communeId && c.active !== false),
    )
    .map((m) => ({ ...m, communeName: d.communes.find((c) => c.id === m.communeId)?.name }));
  const canManage =
    user.role === 'ADMIN' ||
    (user.role === 'COM' && communityActor(d, user).permissions.includes('members'));
  const team = canManage
    ? d.memberships
        .filter((m) => user.role === 'ADMIN' || m.communeId === user.entityId)
        .map((m) => ({
          ...m,
          person: publicIdentity(
            d,
            d.users.find((u) => u.id === m.userId),
            'COM',
          ),
        }))
    : [];
  const admissions = d.admissions
    .filter((a) => user.role === 'ADMIN' || a.applicantId === user.id)
    .map((a) => ({
      ...a,
      applicant: publicIdentity(
        d,
        d.users.find((u) => u.id === a.applicantId),
        'COM',
      ),
    }));
  const invitations = canManage
    ? d.invitations
        .filter((i) =>
          user.role === 'ADMIN'
            ? i.kind !== 'MEMBER'
            : i.kind === 'MEMBER' && i.communeId === user.entityId,
        )
        .map(({ tokenHash: _tokenHash, shareToken, ...i }) => ({
          ...i,
          ...(!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && shareToken
            ? { shareToken }
            : {}),
        }))
    : [];
  return {
    centerFunctions,
    memberships: ownMemberships,
    team,
    admissions,
    invitations,
    centers: d.centers.filter((c) => user.role === 'COM' && c.communeId === user.entityId),
  };
}

function ngoView(d, user) {
  const manage =
    user.role === 'ADMIN' ||
    (user.role === 'ONG' && ngoActor(d, user).ngoPermissions.includes('members'));
  return {
    ngoAccessVersion: d.ngoAccessVersion ?? null,
    ngoMemberships: (d.ngoMemberships ?? [])
      .filter(
        (m) =>
          m.userId === user.id &&
          m.active &&
          d.ngos.some((n) => n.id === m.ngoId && n.active !== false),
      )
      .map((m) => ({ ...m, ngoName: d.ngos.find((n) => n.id === m.ngoId)?.name })),
    ngoTeam: manage
      ? d.ngoMemberships
          .filter((m) => user.role === 'ADMIN' || m.ngoId === user.entityId)
          .map((m) => ({
            ...m,
            person: publicIdentity(
              d,
              d.users.find((u) => u.id === m.userId),
              'ONG',
            ),
          }))
      : [],
    ngoAdmissions: (d.ngoAdmissions ?? [])
      .filter((a) => user.role === 'ADMIN' || a.applicantId === user.id)
      .map((a) => ({
        ...a,
        applicant: publicIdentity(
          d,
          d.users.find((u) => u.id === a.applicantId),
          'ONG',
        ),
      })),
    ngoInvitations: manage
      ? d.ngoInvitations
          .filter((i) =>
            user.role === 'ADMIN'
              ? i.kind === 'NGO'
              : i.ngoId === user.entityId && i.kind === 'NGO_MEMBER',
          )
          .map(({ tokenHash: _tokenHash, shareToken, ...i }) => ({
            ...i,
            ...(!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && shareToken
              ? { shareToken }
              : {}),
          }))
      : [],
  };
}

function responderView(d, user) {
  const admin = user.role === 'ADMIN';
  const manage =
    admin ||
    (user.role === 'BRI' && responderActor(d, user).brigadePermissions.includes('members'));
  return {
    responderAccessVersion: 1,
    brigadeMemberships: d.brigadeMemberships
      .filter(
        (m) =>
          m.userId === user.id &&
          m.active &&
          d.brigades.some((b) => b.id === m.brigadeId && b.active !== false),
      )
      .map((m) => ({ ...m, brigadeName: d.brigades.find((b) => b.id === m.brigadeId)?.name })),
    brigadeTeam: manage
      ? d.brigadeMemberships
          .filter((m) => admin || m.brigadeId === user.entityId)
          .map((m) => ({
            ...m,
            person: publicIdentity(
              d,
              d.users.find((u) => u.id === m.userId),
              'BRI',
            ),
          }))
      : [],
    brigadeAdmissions: d.brigadeAdmissions
      .filter((a) => admin || a.applicantId === user.id)
      .map((a) => ({
        ...a,
        applicant: publicIdentity(
          d,
          d.users.find((u) => u.id === a.applicantId),
          'BRI',
        ),
      })),
    responderInvitations: manage
      ? d.responderInvitations
          .filter((i) =>
            admin
              ? ['BRIGADE', 'BRIGADE_RESPONSIBLE'].includes(i.kind)
              : i.brigadeId === user.entityId && i.kind === 'BRIGADE_MEMBER',
          )
          .map(({ tokenHash: _tokenHash, shareToken, ...i }) => ({
            ...i,
            ...(!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && shareToken
              ? { shareToken }
              : {}),
          }))
      : [],
    eligibleBrigadeIds: ['ADMIN', 'ONG', 'BRI'].includes(user.role)
      ? d.brigades.filter((b) => eligibleBrigade(d, b.id)).map((b) => b.id)
      : [],
  };
}

function identityView(d, user) {
  if (!identityEnabled(d)) return {};
  const isRoot = user.role === 'ADMIN' && user.adminLevel !== 'OPERATOR';
  return {
    identityAccessVersion: 1,
    loginAccesses: d.loginAliases
      .filter((a) => a.userId === user.id)
      .map(({ accessType, username }) => ({ accessType, username })),
    accounts: isRoot
      ? d.users.map((person) => ({
          ...publicIdentity(d, person),
          accountChangedAt: person.accountChangedAt,
          accountChangedBy: person.accountChangedBy,
          accountReason: person.accountReason,
          deletedAt: person.deletedAt,
          accesses: d.loginAliases
            .filter((a) => a.userId === person.id)
            .map(({ accessType, username }) => ({ accessType, username })),
        }))
      : [],
    ...(isRoot ? { adminInvitations: d.adminInvitations ?? [] } : {}),
  };
}

function blockedRoads(d) {
  const blocked = d.graph.edges.filter((e) => e.blocked);
  const nodes = new Set(blocked.flatMap((e) => [e.from, e.to]));
  return {
    nodes: d.graph.nodes.filter((n) => nodes.has(n.id)),
    edges: blocked,
    source: d.graph.source,
    capturedAt: d.graph.capturedAt ?? null,
  };
}

export function suggestedRoute(d, dispatch) {
  if (dispatch.withdrawnAt && dispatch.routeAtWithdrawal) return dispatch.routeAtWithdrawal;
  const destination =
    dispatch.destination ?? d.requests?.find((r) => r.id === dispatch.requestId)?.destination;
  const commune = d.communes?.find((c) => c.id === dispatch.communeId);
  const warehouse = d.warehouses?.find((w) => w.id === dispatch.warehouseId);
  const calculated = cachedRoadRoute(
    warehouse?.geography?.position ?? warehouse?.position,
    destination?.position ?? commune?.position,
  );
  if (calculated) return calculated;
  if (destination && (!commune || destination.position.some((v, i) => v !== commune.position?.[i])))
    return {
      available: false,
      nodeIds: [],
      points: [],
      edgeIds: [],
      distance: 0,
      source: 'No hay una ruta verificada hasta el destino confirmado de esta solicitud.',
    };
  if (d.simulatedOperations === false) {
    return {
      available: false,
      nodeIds: [],
      points: [],
      edgeIds: [],
      distance: 0,
      source: 'Sin recorrido calculado para el destino confirmado.',
    };
  }
  const start = dispatch.warehouseId;
  const goal = dispatch.communeId;
  const starts = d.graph.endpoints?.[start] ?? [start];
  const goals = new Set(d.graph.endpoints?.[goal] ?? [goal]);
  const route = shortestRoadRoute(d.graph, starts, goals);
  if (route)
    return {
      ...route,
      nodeIds: [start, goal],
      source: d.graph.source ?? 'Red vial precargada',
      capturedAt: d.graph.capturedAt ?? null,
    };
  return {
    available: false,
    nodeIds: [],
    points: [],
    edgeIds: [],
    distance: 0,
    source: d.graph.source ?? 'Red vial precargada',
    capturedAt: d.graph.capturedAt ?? null,
  };
}

export function view(d, user) {
  user = identityActor(d, responderActor(d, ngoActor(d, communityActor(d, user))));
  const base = {
    user: publicUser(user),
    communityAccessVersion: d.communityAccessVersion ?? null,
    ...(d.communityAccessVersion ? communityView(d, user) : {}),
    products: d.products,
    emergencies: d.emergencies.map(({ id, name, state }) => ({ id, name, state })),
    activeEmergencyId: null,
    assessmentMethod,
    geographicScenarios: [],
    communes: [],
    ngos: [],
    brigades: [],
    warehouses: [],
    requests: [],
    proposals: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    lots: [],
    stock: [],
    warehouseStock: [],
    movements: [],
    reports: [],
    graph: null,
  };
  if (d.ngoAccessVersion) Object.assign(base, ngoView(d, user));
  if (d.responderAccessVersion) Object.assign(base, responderView(d, user));
  Object.assign(base, identityView(d, user));
  if (d.operationId) base.operationId = d.operationId;
  if (d.administrativeAccessVersion)
    base.administrativeAccessVersion = d.administrativeAccessVersion;
  if (user.role === 'ADMIN') {
    base.communes = d.communes;
    base.ngos = d.ngos;
    base.brigades = d.brigades;
    return base;
  }
  if (user.role === 'PENDING') return base;
  if (user.role === 'COM') {
    base.requests = d.requests.filter((r) => r.communeId === user.entityId);
    base.dispatches = d.dispatches.filter((x) => x.communeId === user.entityId);
    base.receipts = d.receipts.filter((r) => r.communeId === user.entityId);
    base.communes = d.communes.filter((c) => c.id === user.entityId);
  } else if (user.role === 'ONG') {
    base.assignments = d.assignments
      .filter((a) => a.ngoId === user.entityId)
      .map((a) => ({
        ...a,
        issues: reservationIssues(d, a),
        lines: a.lines.map(({ allocations: _allocations, ...line }) => ({
          ...line,
          effectiveQuantity: effectiveCommitment(d, a, line.productId),
        })),
      }));
    base.dispatches = d.dispatches.filter((x) => x.ngoId === user.entityId);
    base.receipts = d.receipts
      .filter((r) => base.dispatches.some((x) => x.id === r.dispatchId))
      .map(({ evidence, ...r }) => ({ ...r, evidenceName: evidence?.name ?? null }));
    const requestIds = new Set(base.assignments.map((x) => x.requestId));
    base.requests = d.requests.filter(
      (r) =>
        requestIds.has(r.id) ||
        (isOpenRequest(d, r) && balance(d, r).some((l) => l.unassigned > 0)),
    );
    base.communes = d.communes.filter((c) => base.requests.some((r) => r.communeId === c.id));
    base.lots = d.lots.filter((l) => l.ngoId === user.entityId);
    base.stock = d.products.map((p) => ({
      productId: p.id,
      ...stock(d, user.entityId, p.id),
      unusableReserved: sum(
        base.lots.filter((l) => l.productId === p.id && !eligibleLot(l)),
        (l) => l.reserved,
      ),
      unusablePhysical: sum(
        base.lots.filter((l) => l.productId === p.id && !eligibleLot(l)),
        (l) => l.physical,
      ),
    }));
    base.movements = d.audit.filter((a) => base.lots.some((l) => l.id === a.objectId));
    base.warehouses = d.warehouses.filter((w) => w.ngoId === user.entityId);
    base.warehouseStock = base.warehouses.flatMap((w) =>
      d.products.map((p) => ({
        warehouseId: w.id,
        productId: p.id,
        ...stock(d, user.entityId, p.id, w.id),
      })),
    );
  } else if (user.role === 'BRI') {
    base.availablePickups = d.assignments
      .filter((a) => availablePickup(d, a))
      .map((a) => {
        const request = d.requests.find((r) => r.id === a.requestId);
        return {
          id: a.id,
          requestId: a.requestId,
          communeId: request.communeId,
          destination: structuredClone(
            d.dispatches.find((x) => x.assignmentId === a.id)?.destination ?? request.destination,
          ),
          ngoId: a.ngoId,
          warehouseId: a.warehouseId,
          version: a.preparationVersion ?? 0,
          preparedAt: a.preparedAt ?? null,
          interrupted: d.dispatches.some(
            (x) => x.assignmentId === a.id && x.state === 'INTERRUMPIDO',
          ),
          usable: !reservationIssues(d, a).length,
          lines: a.lines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity - (l.released ?? 0),
          })),
        };
      });
    base.dispatches = d.dispatches
      .filter(
        (x) =>
          ((x.acceptedAt || x.withdrawnAt || !['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state)) &&
            x.brigadeId === user.entityId) ||
          x.pendingHandoff?.brigadeId === user.entityId,
      )
      .map((x) => ({ ...x, route: suggestedRoute(d, x) }));
    base.receipts = d.receipts
      .filter((r) => base.dispatches.some((x) => x.id === r.dispatchId))
      .map(({ evidence, ...r }) => ({ ...r, evidenceName: evidence?.name ?? null }));
    base.requests = d.requests
      .filter(
        (r) =>
          base.dispatches.some((x) => x.requestId === r.id) ||
          base.availablePickups.some((x) => x.requestId === r.id),
      )
      .map((r) => ({
        id: r.id,
        code: r.code,
        communeId: r.communeId,
        emergencyId: r.emergencyId,
        destination: r.destination,
        submittedBy: r.submittedBy,
        createdAt: r.createdAt,
      }));
    base.communes = d.communes.filter(
      (c) =>
        base.dispatches.some((x) => x.communeId === c.id) ||
        base.availablePickups.some((x) => x.communeId === c.id),
    );
    base.graph = blockedRoads(d);
    base.warehouses = d.warehouses.filter(
      (w) =>
        base.dispatches.some((x) => x.warehouseId === w.id) ||
        base.availablePickups.some((x) => x.warehouseId === w.id),
    );
  }
  base.dispatches = base.dispatches.map((x) => {
    const lines = custodyLines(d, x);
    return {
      ...x,
      preparationPending:
        ['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state) &&
        !x.withdrawnAt &&
        !d.assignments.find((a) => a.id === x.assignmentId)?.preparedAt,
      custody: {
        holder: lines.some((line) => line.quantity > 0) ? x.brigadeId : null,
        location: x.lastLocation ?? null,
        lines,
      },
    };
  });
  base.communes = base.communes.map((c) => withCommunityAssessment(d, c));
  if (user.role !== 'BRI') base.requests = base.requests.map((r) => withRequestAssessment(d, r));
  base.ngos = d.ngos
    .filter(
      (n) =>
        n.id === user.entityId ||
        base.dispatches.some((x) => x.ngoId === n.id) ||
        base.availablePickups?.some((x) => x.ngoId === n.id),
    )
    .map(({ warehouseId: _warehouseId, ...n }) => n);
  base.brigades =
    user.role === 'ONG'
      ? d.brigades.filter(
          (b) => eligibleBrigade(d, b.id) || base.dispatches.some((x) => x.brigadeId === b.id),
        )
      : user.role === 'BRI'
        ? d.brigades.filter(
            (b) =>
              b.id === user.entityId ||
              b.active !== false ||
              base.dispatches.some((x) => x.brigadeId === b.id),
          )
        : d.brigades.filter(
            (b) => b.id === user.entityId || base.dispatches.some((x) => x.brigadeId === b.id),
          );
  const redactUnlinked = (entry, linked) => (linked ? entry : { ...entry, contact: undefined });
  if (user.role === 'ONG') {
    const linkedCommunes = new Set(
      [
        ...base.assignments.map((a) => d.requests.find((r) => r.id === a.requestId)?.communeId),
        ...base.dispatches.map((x) => x.communeId),
      ].filter(Boolean),
    );
    const linkedBrigades = new Set(base.dispatches.map((x) => x.brigadeId));
    base.communes = base.communes.map((c) => redactUnlinked(c, linkedCommunes.has(c.id)));
    base.brigades = base.brigades.map((b) => redactUnlinked(b, linkedBrigades.has(b.id)));
  } else if (user.role === 'BRI') {
    const linkedCommunes = new Set(base.dispatches.map((x) => x.communeId));
    const linkedNgos = new Set(base.dispatches.map((x) => x.ngoId));
    const linkedBrigades = new Set(
      [
        user.entityId,
        ...base.dispatches.map((x) => x.brigadeId),
        ...base.dispatches.map((x) => x.pendingHandoff?.brigadeId),
      ].filter(Boolean),
    );
    base.communes = base.communes.map((c) => redactUnlinked(c, linkedCommunes.has(c.id)));
    base.ngos = base.ngos.map((n) => redactUnlinked(n, linkedNgos.has(n.id)));
    base.brigades = base.brigades.map((b) => redactUnlinked(b, linkedBrigades.has(b.id)));
  }
  return base;
}
