import { simulationProgress } from './simulation-progress.mjs';
import { recoverableProposals } from './proposal-recovery.mjs';
import { view } from './model.mjs';
import { presentationDate } from './presentation.mjs';
import { assignmentNeedsPreparation } from '../shared/assignment-state.mjs';
import { fail, withCommunityAssessment } from './domain-core.mjs';
import { requestInEmergencyContext } from './emergency-context.mjs';
import { emergencyIncludesCommunity } from './emergency-access.mjs';

const dayInPiura = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Lima' });
export const rolePrefix = { COM: 'comuna', ONG: 'ong', BRI: 'brigada', DC: 'defensa-civil', ADMIN: 'admin', PENDING: 'cuenta' };
export function workspaceLocation(raw, user) {
  if (raw && (raw.length > 1200 || !raw.startsWith('/') || raw.startsWith('//'))) fail('Pantalla inválida.', 422);
  const url = new URL(raw || `/${rolePrefix[user.role]}/dashboard`, 'http://workspace.local');
  if (url.pathname === '/login' || url.pathname === '/acceso-admin' || url.pathname === '/') url.pathname = `/${rolePrefix[user.role]}/dashboard`;
  if (url.pathname !== '/acceso-denegado' && !url.pathname.startsWith(`/${rolePrefix[user.role]}/`)) fail('Esta pantalla pertenece a otro rol.', 403);
  return url;
}

function routeReference(route, resource) {
  if (!route) return route;
  if (!route.available && !route.scenario?.normal?.available) return { ...route, points: [], nodeIds: [], edgeIds: [] };
  const path = value => value ? { available: value.available, distance: value.distance ?? 0, duration: value.duration, kind: value.kind ?? 'normal', roadNames: value.roadNames, source: value.source, capturedAt: value.capturedAt, points: [], nodeIds: [], edgeIds: [] } : null;
  return { ...path(route), resource, ...(route.scenario ? { scenario: { ...route.scenario,
    normal: path(route.scenario.normal), alternative: path(route.scenario.alternative),
    closures: route.scenario.closures.map(({ points, ...closure }) => ({ ...closure, points: [] })) } } : {}) };
}
function compactDispatch(x, version) {
  return { ...x,
    ...(x.route ? { route: routeReference(x.route, `/geography/route?dispatchId=${encodeURIComponent(x.id)}&version=${version}`) } : {}),
    ...(x.routeAtWithdrawal ? { routeAtWithdrawal: routeReference(x.routeAtWithdrawal, `/geography/route?dispatchId=${encodeURIComponent(x.id)}&at=withdrawal&version=${version}`) } : {}) };
}
export function dispatchNeedsAttention(x, receipts) {
  return x.state === 'INTERRUMPIDO' || Boolean(x.pendingReturn || x.pendingHandoff) || receipts.some(r => r.dispatchId === x.id && r.state === 'CON_OBSERVACIONES');
}
function dashboardDispatches(data, role) {
  const finalized = new Set(data.receipts.filter(r => r.final !== false).map(r => r.dispatchId));
  const pendingReceipt = x => Boolean(x.arrivedAt && !finalized.has(x.id));
  const custodyPending = x => Boolean(x.arrivedAt && finalized.has(x.id) && x.custody?.lines.some(l => l.quantity > 0));
  const exception = x => Boolean(x.pendingReturn || x.pendingHandoff || x.state === 'INTERRUMPIDO' || custodyPending(x));
  const rank = x => role === 'COM' && pendingReceipt(x) ? 0 : exception(x) ? 1 : x.state === 'EN_TRANSITO' ? 2 : x.state === 'AUTORIZADO' ? 3 : 4;
  return data.dispatches.filter(x => ['AUTORIZADO', 'EN_TRANSITO'].includes(x.state) || exception(x) || pendingReceipt(x))
    .reverse().sort((a, b) => rank(a) - rank(b)).slice(0, 8);
}
function metrics(data) {
  const active = data.requests.filter(r => requestInEmergencyContext(data, r)), ids = new Set(active.map(r => r.id));
  const dispatches = data.dispatches.filter(x => ids.has(x.requestId));
  const receipts = data.receipts.filter(r => ids.has(r.requestId));
  const nextReceipts = dispatches.filter(x => x.state === 'LLEGADA_REGISTRADA' && !receipts.some(r => r.dispatchId === x.id && r.final !== false));
  const totals = data.products.map(p => {
    const rows = active.flatMap(r => r.balance?.filter(b => b.productId === p.id) ?? []);
    const quantity = state => dispatches.filter(x => x.state === state).reduce((sum, x) => sum + ((state === 'LLEGADA_REGISTRADA' ? x.custody?.lines : x.lines)?.find(l => l.productId === p.id)?.quantity ?? 0), 0);
    return { productId: p.id, authorized: quantity('AUTORIZADO'), inTransit: quantity('EN_TRANSITO'), arrived: quantity('LLEGADA_REGISTRADA'), requested: rows.reduce((s, b) => s + b.requested, 0), approved: rows.reduce((s, b) => s + b.approved, 0), withdrawn: rows.reduce((s, b) => s + b.withdrawn, 0), received: rows.reduce((s, b) => s + b.received, 0), approvedNotReceived: rows.reduce((s, b) => s + b.approvedNotReceived, 0), unassigned: rows.reduce((s, b) => s + b.unassigned, 0), unsatisfied: rows.reduce((s, b) => s + b.unsatisfied, 0) };
  }).filter(p => p.requested > 0);
  return { requests: active.length, fulfilled: active.filter(r => r.state === 'ATENDIDA').length,
    unassigned: active.filter(r => r.balance?.some(b => b.unassigned > 0)).length,
    pendingProposals: data.proposals.filter(p => p.state === 'PENDIENTE').length,
    pendingAuthorization: data.assignments.filter(assignmentNeedsPreparation).length,
    pendingReceipts: nextReceipts.length, receipts: receipts.length, lots: data.lots.length, arrived: dispatches.filter(x => x.arrivedAt).length,
    pendingWithdrawal: dispatches.filter(x => x.state === 'AUTORIZADO').length,
    inTransit: dispatches.filter(x => x.state === 'EN_TRANSITO').length,
    interrupted: dispatches.filter(x => x.state === 'INTERRUMPIDO').length,
    incidents: dispatches.filter(x => dispatchNeedsAttention(x, receipts)).length,
    affectedReservations: data.assignments.filter(a => a.issues?.length).length,
    highRisk: data.communes.filter(c => c.risk === 'ALTO').length, communities: data.communes.length, totals };
}

export function projectWorkspace(scope, user, url, revision, geographyVersion = revision, presentationMode = false) {
  const data = view(scope, user), version = encodeURIComponent(geographyVersion);
  const path = url.pathname, search = url.searchParams;
  const dcOverview = user.role === 'DC' && ['/defensa-civil/dashboard', '/defensa-civil/mapa'].includes(path);
  const requestWarnings = user.role === 'COM' && path === '/comuna/solicitudes/nueva' ? data.requests
    .filter(r => r.communeId === user.entityId && Date.now() - Date.parse(r.createdAt) < 86_400_000 && r.balance.some(line => line.unsatisfied > 0))
    .map(({ id, code, communeId, emergencyId, createdAt, balance }) => ({ id, code, communeId, emergencyId, createdAt, balance: balance.filter(line => line.unsatisfied > 0).map(({ productId, unsatisfied }) => ({ productId, unsatisfied })) })) : undefined;
  const dispatchHistory = data.dispatches.length;
  let emergencyContext;
  if (scope.emergencyAccessVersion) {
    const detail = path.match(/\/(solicitudes|propuestas|asignaciones|despachos|recepciones|emergencias|informes)\/([^/]+)$/);
    const collection = detail && { solicitudes: 'requests', propuestas: 'proposals', asignaciones: 'assignments', despachos: 'dispatches', recepciones: 'dispatches', emergencias: 'emergencies', informes: 'reports' }[detail[1]];
    const item = collection && data[collection].find(r => r.id === detail[2]);
    const screens = /\/(dashboard|solicitudes(?:\/nueva)?|propuestas|asignaciones|despachos|recepciones|disponibles|mapa|brechas|entregas|informes)$/.test(path) && !['ADMIN', 'PENDING'].includes(user.role);
    const requested = search.get('emergency') === 'open' ? 'all' : search.get('emergency');
    if (requested && !['active', 'all', 'none'].includes(requested) && !data.emergencies.some(e => e.id === requested)) fail('La emergencia seleccionada no está disponible para tu cuenta.', 404);
    if (item) {
      emergencyContext = collection === 'emergencies' ? item.id : collection === 'reports' ? item.emergency.id : (collection === 'requests' ? item : data.requests.find(r => r.id === item.requestId))?.emergencyId ?? 'none';
      if (requested === 'active' && !data.emergencies.some(e => e.id === emergencyContext && e.state === 'ACTIVA')) fail('El detalle no pertenece a una emergencia en curso. Revisa la selección.', 409);
      if (requested && !['all', 'active'].includes(requested) && requested !== emergencyContext) fail('El detalle pertenece a otra emergencia. Revisa la selección.', 409);
    } else if (screens) emergencyContext = requested || 'all';
    if (emergencyContext !== undefined) {
      data.emergencyContext = emergencyContext;
      const context = { ...scope, emergencyContext }, ids = new Set(data.requests.filter(r => requestInEmergencyContext(context, r)).map(r => r.id));
      data.requests = data.requests.filter(r => ids.has(r.id));
      if (data.availablePickups) data.availablePickups = data.availablePickups.filter(r => ids.has(r.requestId));
      for (const key of ['proposals', 'assignments', 'dispatches', 'receipts']) data[key] = data[key].filter(r => ids.has(r.requestId));
      const selected = data.emergencies.find(e => e.id === emergencyContext);
      if (selected) data.communes = data.communes.filter(c => emergencyIncludesCommunity(selected, c) || data.requests.some(r => r.communeId === c.id));
      data.communes = data.communes.map(c => withCommunityAssessment(context, c));
      data.geographicScenarios = data.geographicScenarios.filter(s => data.communes.some(c => c.id === s.destinationId));
      data.reports = data.reports.filter(r => requestInEmergencyContext(context, { emergencyId: r.emergency.id }));
    }
  }
  const recovery = recoverableProposals(data).map(p => ({ ...p, recoverable: true }));
  const summary = { ...metrics(data), recoverableProposals: recovery.length, preparedPickups: data.assignments.filter(a => a.state === 'RESERVADA' && a.preparedAt).length, availablePickups: data.availablePickups?.length ?? 0 }, pagination = {};
  let lotOptions = [];
  const totals = { dispatchHistory, requests: data.requests.length, receipts: data.receipts.length, dispatches: data.dispatches.length, reports: data.reports.length };
  if (user.role === 'DC' && path.endsWith('/informes') && search.get('zone')) {
    const zone = search.get('zone');
    totals.requests = data.requests.filter(r => r.communeId === zone).length;
    totals.receipts = data.receipts.filter(r => r.communeId === zone).length;
    totals.dispatches = data.dispatches.filter(r => r.communeId === zone).length;
    data.reports = data.reports.filter(r => r.summaryOnly ? r.communeIds.includes(zone) : r.requests.some(request => request.communeId === zone));
    totals.reports = data.reports.length;
  }
  const territories = data.communes.map(c => {
    const requests = data.requests.filter(r => r.communeId === c.id && requestInEmergencyContext(data, r));
    const result = metrics({ ...data, requests });
    return { communeId: c.id, requests: requests.length, fulfilled: result.fulfilled, unassigned: result.unassigned, incidents: result.incidents, totals: result.totals };
  });
  data.dispatches = data.dispatches.map(x => ({ ...compactDispatch(x, version),
    routeVerificationExpiresAt: x.routeVerification?.at && scope.simulatedOperations === false ? new Date(Date.parse(x.routeVerification.at) + (scope.transportPolicy?.routeValidityMinutes ?? 60) * 60000).toISOString() : undefined,
    routeVerificationRequired: ['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state) && (x.routeVerification?.available === false ||
      scope.simulatedOperations === false && (!x.routeVerification?.available || Date.now() - Date.parse(x.routeVerification.at) > (scope.transportPolicy?.routeValidityMinutes ?? 60) * 60000) ||
      !x.route?.available && !x.routeVerification?.available),
  }));
  data.receipts = data.receipts.map(({ evidence, ...r }) => ({ ...r, evidenceName: evidence?.name ?? r.evidenceName ?? null,
    ...(evidence && user.role === 'COM' ? { evidenceUrl: `/api/receipts/${encodeURIComponent(r.dispatchId)}/evidence` } : {}) }));
  data.geographicScenarios = data.geographicScenarios.map(s => ({ ...s, route: routeReference(s.route,
    `/geography/route?scenarioId=${encodeURIComponent(s.id)}&version=${version}`) }));
  data.reports = data.reports.map(report => ({ ...report, dispatches: report.dispatches.map(x => ({ ...compactDispatch(x, version),
    ...(x.route ? { route: routeReference(x.route, `/geography/route?reportId=${encodeURIComponent(report.id)}&dispatchId=${encodeURIComponent(x.id)}&version=${version}`) } : {}),
    ...(x.routeAtWithdrawal ? { routeAtWithdrawal: routeReference(x.routeAtWithdrawal, `/geography/route?reportId=${encodeURIComponent(report.id)}&dispatchId=${encodeURIComponent(x.id)}&at=withdrawal&version=${version}`) } : {}) })) }));
  const perPage = 10;
  const paginate = (key, rows) => {
    const requested = Number(search.get(`${key}Page`) || 1);
    if (!Number.isSafeInteger(requested) || requested < 1) fail('Página inválida.', 422);
    const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / perPage)));
    pagination[key] = { page, pageSize: perPage, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / perPage)) };
    return rows.slice((page - 1) * perPage, page * perPage);
  };
  const filterDate = r => { const value = presentationDate(scope, r.confirmedAt ?? r.createdAt ?? '', presentationMode); return value ? dayInPiura.format(new Date(value)) : ''; };
  const filters = rows => rows.filter(r => (!search.has('attention') || dispatchNeedsAttention(r, data.receipts)) && (!search.has('pendingReceipt') || !data.receipts.some(receipt => receipt.dispatchId === r.id && receipt.final !== false)) && (scope.emergencyAccessVersion || !search.get('emergency') || (r.emergencyId ?? data.requests.find(x => x.id === r.requestId)?.emergencyId) === search.get('emergency')) && (!search.get('brigade') || r.brigadeId === search.get('brigade')) && (!search.get('from') || filterDate(r) >= search.get('from')) && (!search.get('to') || filterDate(r) <= search.get('to')) && (!search.get('product') || r.lines?.some(l => l.productId === search.get('product'))) && (!search.get('status') || r.state === search.get('status')) && (!search.get('zone') || (r.communeId ?? data.requests.find(x => x.id === r.requestId)?.communeId) === search.get('zone')) &&
    (!search.get('q') || `${r.code ?? ''} ${r.situation ?? ''} ${data.communes.find(c => c.id === (r.communeId ?? data.requests.find(x => x.id === r.requestId)?.communeId))?.name ?? ''}`.toLowerCase().includes(search.get('q').toLowerCase())));
  let requestIds = null, dispatchIds = null, receiptGroups;
  if (path.endsWith('/disponibles') && data.availablePickups) data.availablePickups = paginate('availablePickups', data.availablePickups);
  const recoverableIds = new Set(recovery.map(p => p.id));
  data.proposals = data.proposals.map(p => ({ ...p, recoverable: recoverableIds.has(p.id) }));
  let tasks;
  if (user.role === 'ONG' && path.endsWith('/solicitudes')) data.requests = data.requests.filter(r => r.balance.some(l => l.unassigned > 0) && (r.emergencyId == null || data.emergencies.some(e => e.id === r.emergencyId && e.state === 'ACTIVA')));
  if (path.endsWith('/propuestas')) data.proposals = search.get('tab') === 'recoverable' ? recovery : data.proposals.filter(p => search.get('tab') === 'history' ? p.state !== 'PENDIENTE' : p.state === 'PENDIENTE');
  const detail = path.match(/\/(solicitudes|propuestas|asignaciones|despachos|recepciones)\/([^/]+)$/);
  if (detail && detail[2] !== 'nueva') {
    const collection = { solicitudes: 'requests', propuestas: 'proposals', asignaciones: 'assignments', despachos: 'dispatches', recepciones: 'dispatches' }[detail[1]];
    const entity = data[collection].find(r => r.id === detail[2]);
    if (!entity) fail('No se encontró una operación accesible.', 404);
    requestIds = new Set([collection === 'requests' ? entity.id : entity.requestId]);
  } else if (dcOverview) {
    data.requests = []; data.proposals = []; data.assignments = []; data.dispatches = []; data.receipts = []; data.reports = []; data.lots = []; data.movements = [];
  } else if (path.endsWith('/dashboard')) {
    const waiting = dashboardDispatches(data, user.role);
    const requestsById = new Map(data.requests.map(r => [r.id, r]));
    const priorityRank = r => ({ Alta: 0, Media: 1, Baja: 2 }[r?.priority] ?? 3);
    const byRequestPriority = (a, b) => priorityRank(requestsById.get(a.requestId)) - priorityRank(requestsById.get(b.requestId)) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
    const pending = [...data.proposals.filter(p => p.state === 'PENDIENTE'), ...recovery].sort(byRequestPriority).slice(0, 6);
    const assignments = data.assignments.filter(a => assignmentNeedsPreparation(a) || a.issues?.length)
      .sort((a, b) => Number(Boolean(b.issues?.length)) - Number(Boolean(a.issues?.length)) || byRequestPriority(a, b)).slice(0, 6);
    const active = data.requests.filter(r => requestInEmergencyContext(data, r) && r.state !== 'ATENDIDA').sort((a, b) =>
      ({ Alta: 0, Media: 1, Baja: 2 }[a.priority] ?? 3) - ({ Alta: 0, Media: 1, Baja: 2 }[b.priority] ?? 3) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))).slice(0, 6);
    requestIds = new Set([...active.map(r => r.id), ...waiting.map(x => x.requestId), ...pending.map(p => p.requestId), ...assignments.map(a => a.requestId), ...(data.availablePickups ?? []).map(a => a.requestId)]);
    tasks = { requests: active.map(r => r.id), proposals: pending.map(p => p.id), assignments: assignments.map(a => a.id), dispatches: waiting.map(x => x.id) };
    if (search.has('map')) requestIds = null;
    else { data.proposals = pending; data.assignments = assignments; data.dispatches = waiting; }
    data.reports = []; data.lots = []; data.movements = [];
  } else {
    const reportTab = search.get('tipo') || 'comunidades';
    const listKey = path.endsWith('/informes') ? ({ comunidades: 'requests', recepciones: 'receipts', rutas: 'dispatches' }[reportTab] ?? null) : path.endsWith('/entregas') ? 'receipts' : path.endsWith('/solicitudes') ? 'requests' : path.endsWith('/propuestas') ? 'proposals' : path.endsWith('/asignaciones') ? 'assignments' : path.endsWith('/despachos') ? 'dispatches' : path.endsWith('/recepciones') ? 'dispatches' : null;
    if (listKey) {
      let rows = filters([...data[listKey]].reverse());
      if (user.role === 'COM' && path.endsWith('/recepciones')) {
        const finalized = new Set([...data.receipts.filter(r => r.final !== false).map(r => r.dispatchId), ...data.dispatches.filter(x => ['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state)).map(x => x.id)]);
        const section = x => finalized.has(x.id) ? 'completed' : x.arrivedAt ? 'pending' : 'expected';
        receiptGroups = { pending: 0, expected: 0, completed: 0 };
        for (const row of rows) receiptGroups[section(row)]++;
        const selected = search.get('receiptSection') || 'pending';
        if (!Object.hasOwn(receiptGroups, selected)) fail('Sección de recepciones inválida.', 422);
        rows = rows.filter(x => section(x) === selected);
      }
      data[listKey] = paginate(listKey, rows);
      requestIds = new Set(data[listKey].map(r => listKey === 'requests' ? r.id : r.requestId));
      if (listKey === 'receipts') dispatchIds = new Set(data.receipts.map(r => r.dispatchId));
      if (listKey === 'dispatches') dispatchIds = new Set(data.dispatches.map(x => x.id));
    }
  }
  if (requestIds) {
    data.requests = data.requests.filter(r => requestIds.has(r.id));
    for (const key of ['proposals', 'assignments', 'dispatches', 'receipts']) data[key] = data[key].filter(r => requestIds.has(r.requestId));
  }
  if (dispatchIds) { data.receipts = data.receipts.filter(r => dispatchIds.has(r.dispatchId)); data.dispatches = data.dispatches.filter(x => dispatchIds.has(x.id)); }
  if (!path.includes('/inventario')) { data.movements = []; if (!path.includes('/asignaciones/') && !path.includes('/propuestas/')) data.lots = []; }
  const product = path.match(/\/inventario\/productos\/([^/]+)$/)?.[1];
  if (product) {
    data.lots = data.lots.filter(l => l.productId === product);
    lotOptions = data.lots.map(({ id, batch, warehouseId, physical, reserved }) => ({ id, batch, warehouseId, physical, reserved }));
    data.lots = paginate('lots', [...data.lots].reverse());
    data.movements = paginate('movements', [...data.movements.filter(a => typeof a.detail === 'object' && a.detail.productId === product)].reverse());
  }
  if (!product) data.lots = [];
  if (!path.includes('/informes')) data.reports = [];
  if (path.endsWith('/informes') && search.get('tipo') === 'finales') data.reports = paginate('reports', [...data.reports].reverse());
  if (path.includes('/solicitudes/') || path.includes('/propuestas/') || path.includes('/asignaciones/') || path.includes('/recepciones/')) data.geographicScenarios = [];
  if (user.role === 'DC' && (path.endsWith('/mapa') || path.endsWith('/brechas'))) {
    const activeIds = new Set(data.requests.filter(r => requestInEmergencyContext(data, r) && (!search.get('detailZone') || r.communeId === search.get('detailZone'))).map(r => r.id));
    data.receipts = path.endsWith('/brechas') && search.get('detailZone') ? data.receipts.filter(r => activeIds.has(r.requestId) && r.communeId === search.get('detailZone')) : [];
    data.requests = path.endsWith('/brechas') && search.get('detailZone') ? data.requests.filter(r => activeIds.has(r.id)) : [];
    data.proposals = []; data.assignments = []; data.dispatches = path.endsWith('/brechas') && search.get('detailZone') ? data.dispatches.filter(x => activeIds.has(x.requestId)) : [];
    if (path.endsWith('/brechas')) data.geographicScenarios = [];
  }
  if (path.includes('/inventario') || path.endsWith('/solicitudes/nueva') || path.endsWith('/acceso-denegado')) {
    data.requests = []; data.proposals = []; data.assignments = []; data.dispatches = []; data.receipts = []; data.geographicScenarios = [];
    if (!product) data.movements = [];
  }
  if (path.endsWith('/dashboard') && !dcOverview && !search.has('map')) data.geographicScenarios = [];
  if (path.endsWith('/informes') && search.get('tipo') !== 'finales') data.reports = [];
  if (user.role === 'ADMIN' && (path === '/admin/usuarios' || path === '/admin/dashboard')) {
    const accountState = search.get('accountState');
    const access = search.get('access');
    const q = (search.get('q') || '').trim().toLocaleLowerCase('es');
    const filteredAccounts = (data.accounts ?? []).filter(
      person =>
        !person.accesses.every(a => a.accessType === 'DC') &&
        (!accountState || accountState === 'all' || person.accountState === accountState) &&
        (!access || person.accesses.some(a => a.accessType === access)) &&
        (!q ||
          `${person.name} ${person.accesses.map(a => a.username).join(' ')}`
            .toLocaleLowerCase('es')
            .includes(q)),
    );
    data.accounts = paginate('accounts', filteredAccounts);
  }
  if (path.endsWith('/emergencias') && search.get('tab') !== 'coordination') data.emergencies = paginate('emergencies', data.emergencies.filter(e => (!search.get('state') || e.state === search.get('state')) && (!search.get('hazard') || e.hazardType === search.get('hazard')) && (!search.get('coordinator') || e.coordinator?.userId === search.get('coordinator')) && (!search.get('q') || e.name.toLowerCase().includes(search.get('q').toLowerCase()))).slice().reverse());
  const simulationId = path.match(/^\/admin\/emergencias\/([^/]+)$/)?.[1];
  const simulation = simulationProgress(scope, user, scope.emergencies.find(e => e.id === simulationId));
  if (simulation) {
    const selected = search.get('community') ?? simulation.communities[0]?.id;
    if (selected && !simulation.communities.some(c => c.id === selected)) fail('La comunidad no participa en este simulacro.', 404);
    const operations = simulation.operations.filter(r => !selected || r.communeId === selected);
    data.emergencies = data.emergencies.map(e => e.id === simulationId ? { ...e, progress: { communities: simulation.communities, selectedCommunityId: selected, operations: paginate('simulationOperations', operations) } } : e);
  }
  if (!/\/emergencias\/[^/]+$/.test(path)) data.emergencies = data.emergencies.map(({ history, ...e }) => e);
  return { ...data, workspace: { screen: `${path}${url.search}`, revision, generatedAt: new Date().toISOString(), emergencyContext, pagination, summary, territories, totals, lotOptions, ...(requestWarnings ? { requestWarnings } : {}), ...(tasks ? { tasks } : {}), ...(receiptGroups ? { receiptGroups } : {}) } };
}
