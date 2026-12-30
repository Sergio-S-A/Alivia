import { view } from './browser/projection.mjs';
import { assignmentNeedsPreparation } from '@alivia/contracts/assignment-state.mjs';
import { compareAttention } from './assessments.mjs';
import { isOpenRequest } from './community-access.mjs';
import { fail } from './domain-core.mjs';

const dayInPiura = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'America/Lima',
});
export const rolePrefix = {
  COM: 'comuna',
  ONG: 'ong',
  BRI: 'brigada',
  ADMIN: 'admin',
  PENDING: 'cuenta',
};
export function workspaceLocation(raw, user) {
  if (raw && (raw.length > 1200 || !raw.startsWith('/') || raw.startsWith('//')))
    fail('Pantalla inválida.', 422);
  if (!rolePrefix[user.role]) fail('Perfil operativo no disponible.', 403);
  const isOperator = user.role === 'ADMIN' && user.adminLevel === 'OPERATOR';
  const defaultPath = isOperator ? '/admin/comunidades' : `/${rolePrefix[user.role]}/dashboard`;
  const url = new URL(raw || defaultPath, 'http://workspace.local');
  if (url.pathname === '/login' || url.pathname === '/') url.pathname = defaultPath;
  if (isOperator && url.pathname === '/admin/dashboard') url.pathname = '/admin/comunidades';
  if (/^\/(?:admin\/emergencias|ong\/propuestas)(?:\/|$)/.test(url.pathname))
    fail('Pantalla no disponible.', 404);
  if (isOperator && (url.pathname === '/admin/usuarios' || url.pathname === '/admin/actividad'))
    fail('Acceso reservado al Superadministrador titular.', 403);
  url.searchParams.delete('emergency');
  if (url.pathname !== '/acceso-denegado' && !url.pathname.startsWith(`/${rolePrefix[user.role]}/`))
    fail('Esta pantalla pertenece a otro rol.', 403);
  return url;
}

function routeReference(route, resource) {
  if (!route) return route;
  if (!route.available && !route.scenario?.normal?.available)
    return { ...route, points: [], nodeIds: [], edgeIds: [] };
  const path = (value) =>
    value
      ? {
          available: value.available,
          distance: value.distance ?? 0,
          duration: value.duration,
          kind: value.kind ?? 'normal',
          roadNames: value.roadNames,
          source: value.source,
          capturedAt: value.capturedAt,
          points: [],
          nodeIds: [],
          edgeIds: [],
        }
      : null;
  return {
    ...path(route),
    resource,
    ...(route.scenario
      ? {
          scenario: {
            ...route.scenario,
            normal: path(route.scenario.normal),
            alternative: path(route.scenario.alternative),
            closures: route.scenario.closures.map(({ points, ...closure }) => ({
              ...closure,
              points: [],
            })),
          },
        }
      : {}),
  };
}
function compactDispatch(x, version) {
  return {
    ...x,
    ...(x.route
      ? {
          route: routeReference(
            x.route,
            `/geography/route?dispatchId=${encodeURIComponent(x.id)}&version=${version}`,
          ),
        }
      : {}),
    ...(x.routeAtWithdrawal
      ? {
          routeAtWithdrawal: routeReference(
            x.routeAtWithdrawal,
            `/geography/route?dispatchId=${encodeURIComponent(x.id)}&at=withdrawal&version=${version}`,
          ),
        }
      : {}),
  };
}
export function dispatchNeedsAttention(x, receipts) {
  return (
    x.state === 'INTERRUMPIDO' ||
    Boolean(x.pendingReturn || x.pendingHandoff) ||
    receipts.some((r) => r.dispatchId === x.id && r.state === 'CON_OBSERVACIONES')
  );
}
function dashboardDispatches(data, role) {
  const finalized = new Set(
    data.receipts.filter((r) => r.final !== false).map((r) => r.dispatchId),
  );
  const pendingReceipt = (x) => Boolean(x.arrivedAt && !finalized.has(x.id));
  const custodyPending = (x) =>
    Boolean(x.arrivedAt && finalized.has(x.id) && x.custody?.lines.some((l) => l.quantity > 0));
  const exception = (x) =>
    Boolean(x.pendingReturn || x.pendingHandoff || x.state === 'INTERRUMPIDO' || custodyPending(x));
  const rank = (x) =>
    role === 'COM' && pendingReceipt(x)
      ? 0
      : exception(x)
        ? 1
        : x.state === 'EN_TRANSITO'
          ? 2
          : x.state === 'AUTORIZADO'
            ? 3
            : 4;
  return data.dispatches
    .filter(
      (x) => ['AUTORIZADO', 'EN_TRANSITO'].includes(x.state) || exception(x) || pendingReceipt(x),
    )
    .reverse()
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 8);
}
function metrics(data) {
  const active = data.requests,
    ids = new Set(active.map((r) => r.id));
  const dispatches = data.dispatches.filter((x) => ids.has(x.requestId));
  const receipts = data.receipts.filter((r) => ids.has(r.requestId));
  const nextReceipts = dispatches.filter(
    (x) =>
      x.state === 'LLEGADA_REGISTRADA' &&
      !receipts.some((r) => r.dispatchId === x.id && r.final !== false),
  );
  const totals = data.products
    .map((p) => {
      const rows = active.flatMap((r) => r.balance?.filter((b) => b.productId === p.id) ?? []);
      const quantity = (state) =>
        dispatches
          .filter((x) => x.state === state)
          .reduce(
            (sum, x) =>
              sum +
              ((state === 'LLEGADA_REGISTRADA' ? x.custody?.lines : x.lines)?.find(
                (l) => l.productId === p.id,
              )?.quantity ?? 0),
            0,
          );
      return {
        productId: p.id,
        authorized: quantity('AUTORIZADO'),
        inTransit: quantity('EN_TRANSITO'),
        arrived: quantity('LLEGADA_REGISTRADA'),
        requested: rows.reduce((s, b) => s + b.requested, 0),
        approved: rows.reduce((s, b) => s + b.approved, 0),
        withdrawn: rows.reduce((s, b) => s + b.withdrawn, 0),
        received: rows.reduce((s, b) => s + b.received, 0),
        approvedNotReceived: rows.reduce((s, b) => s + b.approvedNotReceived, 0),
        unassigned: rows.reduce((s, b) => s + b.unassigned, 0),
        unsatisfied: rows.reduce((s, b) => s + b.unsatisfied, 0),
      };
    })
    .filter((p) => p.requested > 0);
  return {
    requests: active.length,
    fulfilled: active.filter((r) => r.state === 'ATENDIDA').length,
    unassigned: active.filter((r) => r.balance?.some((b) => b.unassigned > 0)).length,
    pendingProposals: data.proposals.filter((p) => p.state === 'PENDIENTE').length,
    pendingAuthorization: data.assignments.filter(assignmentNeedsPreparation).length,
    pendingReceipts: nextReceipts.length,
    receipts: receipts.length,
    lots: data.lots.length,
    arrived: dispatches.filter((x) => x.arrivedAt).length,
    pendingWithdrawal: dispatches.filter((x) => x.state === 'AUTORIZADO').length,
    inTransit: dispatches.filter((x) => x.state === 'EN_TRANSITO').length,
    interrupted: dispatches.filter((x) => x.state === 'INTERRUMPIDO').length,
    incidents: dispatches.filter((x) => dispatchNeedsAttention(x, receipts)).length,
    affectedReservations: data.assignments.filter((a) => a.issues?.length).length,
    highRisk: data.communes.filter((c) => c.risk === 'ALTO').length,
    communities: data.communes.length,
    totals,
  };
}

export function projectWorkspace(scope, user, url, revision, geographyVersion = revision) {
  const data = view(scope, user),
    version = encodeURIComponent(geographyVersion);
  const path = url.pathname,
    search = url.searchParams;
  const requestWarnings =
    user.role === 'COM' && path === '/comuna/solicitudes/nueva'
      ? data.requests
          .filter(
            (r) =>
              r.communeId === user.entityId &&
              isOpenRequest(scope, r) &&
              Date.now() - Date.parse(r.createdAt) < 86_400_000 &&
              r.balance.some((line) => line.unsatisfied > 0),
          )
          .map(({ id, code, communeId, emergencyId, createdAt, balance }) => ({
            id,
            code,
            communeId,
            emergencyId,
            createdAt,
            balance: balance
              .filter((line) => line.unsatisfied > 0)
              .map(({ productId, unsatisfied }) => ({ productId, unsatisfied })),
          }))
      : undefined;
  const dispatchHistory = data.dispatches.length;
  const summary = {
      ...metrics(data),
      preparedPickups: data.assignments.filter((a) => a.state === 'RESERVADA' && a.preparedAt)
        .length,
      availablePickups: data.availablePickups?.length ?? 0,
    },
    pagination = {};
  let lotOptions = [];
  const totals = {
    dispatchHistory,
    requests: data.requests.length,
    receipts: data.receipts.length,
    dispatches: data.dispatches.length,
    reports: data.reports.length,
  };
  data.dispatches = data.dispatches.map((x) => ({
    ...compactDispatch(x, version),
    routeVerificationExpiresAt:
      x.routeVerification?.at && scope.simulatedOperations === false
        ? new Date(
            Date.parse(x.routeVerification.at) +
              (scope.transportPolicy?.routeValidityMinutes ?? 60) * 60000,
          ).toISOString()
        : undefined,
    routeVerificationRequired:
      ['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state) &&
      (x.routeVerification?.available === false ||
        (scope.simulatedOperations === false &&
          (!x.routeVerification?.available ||
            Date.now() - Date.parse(x.routeVerification.at) >
              (scope.transportPolicy?.routeValidityMinutes ?? 60) * 60000)) ||
        (!x.route?.available && !x.routeVerification?.available)),
  }));
  data.receipts = data.receipts.map(({ evidence, ...r }) => ({
    ...r,
    evidenceName: evidence?.name ?? r.evidenceName ?? null,
    ...(evidence && user.role === 'COM'
      ? { evidenceUrl: `/api/receipts/${encodeURIComponent(r.dispatchId)}/evidence` }
      : {}),
  }));
  const perPage = 10;
  const paginate = (key, rows) => {
    const requested = Number(search.get(`${key}Page`) || 1);
    if (!Number.isSafeInteger(requested) || requested < 1) fail('Página inválida.', 422);
    const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / perPage)));
    pagination[key] = {
      page,
      pageSize: perPage,
      total: rows.length,
      totalPages: Math.max(1, Math.ceil(rows.length / perPage)),
    };
    return rows.slice((page - 1) * perPage, page * perPage);
  };
  const communityReceipts = user.role === 'COM' && path.endsWith('/recepciones');
  const receiptDates = communityReceipts
    ? new Map(
        data.receipts
          .filter((receipt) => receipt.final !== false)
          .map((receipt) => [receipt.dispatchId, receipt.confirmedAt]),
      )
    : null;
  function filterDate(row) {
    const raw =
      (receiptDates && (receiptDates.get(row.id) || row.arrivedAt)) ||
      row.confirmedAt ||
      row.createdAt;
    const date = Date.parse(raw);
    return Number.isFinite(date) ? dayInPiura.format(date) : '';
  }
  const filters = (rows) =>
    rows.filter(
      (r) =>
        (!search.has('attention') || dispatchNeedsAttention(r, data.receipts)) &&
        (!search.has('pendingReceipt') ||
          !data.receipts.some(
            (receipt) => receipt.dispatchId === r.id && receipt.final !== false,
          )) &&
        (!search.get('brigade') || r.brigadeId === search.get('brigade')) &&
        (!search.get('from') || filterDate(r) >= search.get('from')) &&
        (!search.get('to') || filterDate(r) <= search.get('to')) &&
        (!search.get('product') || r.lines?.some((l) => l.productId === search.get('product'))) &&
        (!search.get('status') || r.state === search.get('status')) &&
        (!search.get('zone') ||
          (r.communeId ?? data.requests.find((x) => x.id === r.requestId)?.communeId) ===
            search.get('zone')) &&
        (!search.get('q') ||
          `${r.code ?? ''} ${r.situation ?? ''} ${data.communes.find((c) => c.id === (r.communeId ?? data.requests.find((x) => x.id === r.requestId)?.communeId))?.name ?? ''}`
            .toLowerCase()
            .includes(search.get('q').toLowerCase())),
    );
  let requestIds = null,
    dispatchIds = null,
    receiptGroups,
    receiptSection,
    regionSummary;
  const requestedDeptParam = search.get('department');
  const validDeptParam =
    requestedDeptParam && /^(?:0[1-9]|1[0-9]|2[0-5])$/.test(requestedDeptParam)
      ? requestedDeptParam
      : '';
  const communeDeptById = new Map(
    data.communes.map((c) => [c.id, c.administrativeArea?.departmentCode ?? '']),
  );
  const ngoDeptById = new Map(
    data.ngos.map((n) => [n.id, n.administrativeArea?.departmentCode ?? '']),
  );
  if (
    user.role === 'BRI' &&
    (path.endsWith('/disponibles') || path.endsWith('/dashboard')) &&
    data.availablePickups
  ) {
    const ownBrigade = data.brigades.find((b) => b.id === user.entityId);
    const ownDeptCode = ownBrigade?.administrativeArea?.departmentCode ?? '';
    const ownDeptName = ownBrigade?.administrativeArea?.departmentName ?? '';
    const allPickups = data.availablePickups;
    const matchesDept = (pickup, deptCode) =>
      !deptCode ||
      communeDeptById.get(pickup.communeId) === deptCode ||
      ngoDeptById.get(pickup.ngoId) === deptCode;
    const localCount = ownDeptCode
      ? allPickups.filter((pickup) => matchesDept(pickup, ownDeptCode)).length
      : allPickups.length;
    const activeDepartment =
      requestedDeptParam === 'all' ? 'all' : validDeptParam || (ownDeptCode ? ownDeptCode : 'all');
    if (path.endsWith('/disponibles')) {
      const filteredPickups =
        activeDepartment === 'all'
          ? allPickups
          : allPickups.filter((pickup) => matchesDept(pickup, activeDepartment));
      data.availablePickups = paginate('availablePickups', filteredPickups);
    } else if (ownDeptCode) {
      const localPickups = allPickups.filter((pickup) => matchesDept(pickup, ownDeptCode));
      if (localPickups.length > 0) data.availablePickups = localPickups;
    }
    regionSummary = {
      ownDepartmentCode: ownDeptCode || null,
      ownDepartmentName: ownDeptName || null,
      activeDepartment,
      localCount: scope.regionCounts?.localCount ?? localCount,
      nationalCount: scope.regionCounts?.nationalCount ?? allPickups.length,
    };
  }
  let tasks;
  if (
    user.role === 'ONG' &&
    (path.endsWith('/solicitudes') || (path.endsWith('/dashboard') && search.has('map')))
  ) {
    const openRequests = data.requests.filter(
      (r) => r.balance.some((l) => l.unassigned > 0) && isOpenRequest(scope, r),
    );
    const ownNgo = data.ngos.find((n) => n.id === user.entityId);
    const ownDeptCode = ownNgo?.administrativeArea?.departmentCode ?? '';
    const ownDeptName = ownNgo?.administrativeArea?.departmentName ?? '';
    const localCount = ownDeptCode
      ? openRequests.filter((r) => communeDeptById.get(r.communeId) === ownDeptCode).length
      : openRequests.length;
    const activeDepartment =
      requestedDeptParam === 'all' ? 'all' : validDeptParam || (ownDeptCode ? ownDeptCode : 'all');
    if (path.endsWith('/solicitudes')) {
      data.requests =
        activeDepartment === 'all'
          ? openRequests
          : openRequests.filter((r) => communeDeptById.get(r.communeId) === activeDepartment);
    } else if (activeDepartment !== 'all') {
      data.requests = data.requests.filter(
        (r) => communeDeptById.get(r.communeId) === activeDepartment,
      );
    }
    regionSummary = {
      ownDepartmentCode: ownDeptCode || null,
      ownDepartmentName: ownDeptName || null,
      activeDepartment,
      localCount: scope.regionCounts?.localCount ?? localCount,
      nationalCount: scope.regionCounts?.nationalCount ?? openRequests.length,
    };
  }
  const detail = path.match(/\/(solicitudes|asignaciones|despachos|recepciones)\/([^/]+)$/);
  if (detail && detail[2] !== 'nueva') {
    const collection = {
      solicitudes: 'requests',
      asignaciones: 'assignments',
      despachos: 'dispatches',
      recepciones: 'dispatches',
    }[detail[1]];
    const entity = data[collection].find((r) => r.id === detail[2]);
    if (!entity) fail('No se encontró una operación accesible.', 404);
    requestIds = new Set([collection === 'requests' ? entity.id : entity.requestId]);
  } else if (path.endsWith('/dashboard')) {
    const waiting = dashboardDispatches(data, user.role);
    const requestsById = new Map(data.requests.map((r) => [r.id, r]));
    const priorityRank = (r) => ({ Alta: 0, Media: 1, Baja: 2 })[r?.priority] ?? 3;
    const byRequestPriority = (a, b) =>
      priorityRank(requestsById.get(a.requestId)) - priorityRank(requestsById.get(b.requestId)) ||
      String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
    const assignments = data.assignments
      .filter((a) => assignmentNeedsPreparation(a) || a.issues?.length)
      .sort(
        (a, b) =>
          Number(Boolean(b.issues?.length)) - Number(Boolean(a.issues?.length)) ||
          byRequestPriority(a, b),
      )
      .slice(0, 6);
    const ownNgoDept =
      user.role === 'ONG'
        ? (data.ngos.find((n) => n.id === user.entityId)?.administrativeArea?.departmentCode ?? '')
        : '';
    const active = data.requests
      .filter(
        (r) =>
          r.state !== 'ATENDIDA' &&
          (user.role !== 'ONG' ||
            (isOpenRequest(scope, r) && r.balance.some((l) => l.unassigned > 0))),
      )
      .sort((a, b) => {
        if (ownNgoDept) {
          const aLocal = communeDeptById.get(a.communeId) === ownNgoDept ? 0 : 1;
          const bLocal = communeDeptById.get(b.communeId) === ownNgoDept ? 0 : 1;
          if (aLocal !== bLocal) return aLocal - bLocal;
        }
        return compareAttention(a, b);
      })
      .slice(0, 6);
    requestIds = new Set([
      ...active.map((r) => r.id),
      ...waiting.map((x) => x.requestId),
      ...assignments.map((a) => a.requestId),
      ...(data.availablePickups ?? []).map((a) => a.requestId),
    ]);
    tasks = {
      requests: active.map((r) => r.id),
      assignments: assignments.map((a) => a.id),
      dispatches: waiting.map((x) => x.id),
    };
    if (search.has('map')) requestIds = null;
    else {
      data.assignments = assignments;
      data.dispatches = waiting;
    }
    data.reports = [];
    data.lots = [];
    data.movements = [];
  } else {
    const listKey = path.endsWith('/solicitudes')
      ? 'requests'
      : path.endsWith('/asignaciones')
        ? 'assignments'
        : path.endsWith('/despachos') || path.endsWith('/recepciones')
          ? 'dispatches'
          : null;
    if (listKey) {
      let rows = filters([...data[listKey]].reverse());
      if (listKey === 'requests' && user.role === 'ONG') rows.sort(compareAttention);
      if (user.role === 'COM' && path.endsWith('/recepciones')) {
        const finalized = new Set([
          ...data.receipts.filter((r) => r.final !== false).map((r) => r.dispatchId),
          ...data.dispatches
            .filter((x) =>
              ['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state),
            )
            .map((x) => x.id),
        ]);
        const section = (x) =>
          finalized.has(x.id) ? 'completed' : x.arrivedAt ? 'pending' : 'expected';
        receiptGroups = { pending: 0, expected: 0, completed: 0 };
        for (const row of rows) receiptGroups[section(row)]++;
        const defaultSection =
          receiptGroups.pending > 0
            ? 'pending'
            : receiptGroups.expected > 0
              ? 'expected'
              : receiptGroups.completed > 0
                ? 'completed'
                : 'pending';
        const selected = search.get('receiptSection') || defaultSection;
        if (!Object.hasOwn(receiptGroups, selected)) fail('Sección de recepciones inválida.', 422);
        receiptSection = selected;
        rows = rows.filter((x) => section(x) === selected);
      }
      data[listKey] = paginate(listKey, rows);
      requestIds = new Set(data[listKey].map((r) => (listKey === 'requests' ? r.id : r.requestId)));
      if (listKey === 'dispatches') dispatchIds = new Set(data.dispatches.map((x) => x.id));
    }
  }
  if (requestIds) {
    data.requests = data.requests.filter((r) => requestIds.has(r.id));
    for (const key of ['proposals', 'assignments', 'dispatches', 'receipts'])
      data[key] = data[key].filter((r) => requestIds.has(r.requestId));
  }
  if (dispatchIds) {
    data.receipts = data.receipts.filter((r) => dispatchIds.has(r.dispatchId));
    data.dispatches = data.dispatches.filter((x) => dispatchIds.has(x.id));
  }
  if (!path.includes('/inventario')) {
    data.movements = [];
    if (!path.includes('/asignaciones/')) data.lots = [];
  }
  const product = path.match(/\/inventario\/productos\/([^/]+)$/)?.[1];
  if (product) {
    data.lots = data.lots.filter((l) => l.productId === product);
    lotOptions = data.lots.map(
      ({ id, batch, warehouseId, expiry, physical, reserved, version }) => ({
        id,
        batch,
        warehouseId,
        expiry,
        physical,
        reserved,
        version,
      }),
    );
    data.lots = paginate('lots', [...data.lots].reverse());
    data.movements = paginate(
      'movements',
      [
        ...data.movements.filter(
          (a) => typeof a.detail === 'object' && a.detail.productId === product,
        ),
      ].reverse(),
    );
  }
  if (!product) data.lots = [];
  if (
    path.includes('/inventario') ||
    path.endsWith('/solicitudes/nueva') ||
    path.endsWith('/acceso-denegado')
  ) {
    data.requests = [];
    data.proposals = [];
    data.assignments = [];
    data.dispatches = [];
    data.receipts = [];
    data.geographicScenarios = [];
    if (!product) data.movements = [];
  }
  if (user.role === 'ADMIN' && (path === '/admin/usuarios' || path === '/admin/dashboard')) {
    const accountState = search.get('accountState');
    const access = search.get('access');
    const q = (search.get('q') || '').trim().toLocaleLowerCase('es');
    const filteredAccounts = (data.accounts ?? []).filter(
      (person) =>
        !person.accesses.every((a) => a.accessType === 'DC') &&
        (!accountState || accountState === 'all' || person.accountState === accountState) &&
        (!access || person.accesses.some((a) => a.accessType === access)) &&
        (!q ||
          `${person.name} ${person.accesses.map((a) => a.username).join(' ')}`
            .toLocaleLowerCase('es')
            .includes(q)),
    );
    data.accounts = paginate('accounts', filteredAccounts);
  }
  return {
    ...data,
    workspace: {
      screen: `${path}${url.search}`,
      revision,
      generatedAt: new Date().toISOString(),
      pagination,
      summary,
      totals,
      lotOptions,
      ...(requestWarnings ? { requestWarnings } : {}),
      ...(tasks ? { tasks } : {}),
      ...(receiptGroups ? { receiptGroups } : {}),
      ...(receiptSection ? { receiptSection } : {}),
      ...(regionSummary ? { regionSummary } : {}),
    },
  };
}
