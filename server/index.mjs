import { ResponseCache, sendCachedJson } from './response-cache.mjs';
import { createWorkspaceEvents, workspaceFingerprint } from './workspace-events.mjs';
import { staticAsset, acceptsGzip } from './static-assets.mjs';
import { workspaceLocation, projectWorkspace, dispatchNeedsAttention } from './workspace.mjs';
import { resolveEmergencyScope } from './emergency-access.mjs';
import { responderActor } from './responder-access.mjs';
import { custodyLines } from './domain-core.mjs';
import { calculateRoadRoute, routingServiceUrl, validRoutePoint } from './route-service.mjs';
import { allowsRequestOrigin } from './request-origin.mjs';
import { AttemptLimits } from './attempt-limits.mjs';
import { clientIp } from './client-ip.mjs';
import { openSessionStore } from './session-store.mjs';
import { ALLOWED_CASE_STAGES, ALLOWED_CATEGORIES, buildPublicSummary, buildPublicTracking, queryPublicCases, queryPublicTransactions, transactionsToCsv } from './public-ledger.mjs';
import { publicDemoUsernames } from './public-demo.mjs';
import { checkEmergencyContext } from './emergency-operations.mjs';
import { requestInEmergencyContext } from './emergency-context.mjs';
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { resolve, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { startMaintenance } from './maintenance.mjs';
import { openStore } from "./database.mjs";
import { accessTypes, identityEnabled, normalizeUsername, publicIdentity, validUsername } from './identity-access.mjs';
import { administrativeList, administrativeMetadata, districtGeometry } from './administrative-territory.mjs';
import {
    execute,
    suggestedRoute,
    view,
    publicUser,
    DomainError,
} from "./model.mjs";
import { accountDefinitions } from "./config.mjs";
import { manifest, deliveryAct } from "./documents.mjs";
import { presentOperations, presentRoute, storagePayload } from "./presentation.mjs";
import {
    communityReport,
    receiptReport,
    routeReport,
    finalReport,
    routesWorkbook,
} from "./report-documents.mjs";
import { applyVerifiedGeography, operations } from "./geography.mjs";
import { assertRuntimeMode, operationalMode, readAccounts, configuredUsers, passwordRecordAsync, validPasswordAsync, defaultDataDirectory } from "./auth.mjs";
import { activateAdministrator, registerIdentity, findInvitation } from './communities.mjs';
import {
    territory,
    floodMetadata,
    floodInBounds,
    parseMapBounds,
} from "./territory.mjs";

assertRuntimeMode();
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = defaultDataDirectory;
if (existsSync(join(dataDir, 'ARCHIVADA.txt'))) throw new Error('Esta base está archivada. Restaura su respaldo en otra carpeta para recuperarla de forma explícita.');
const port = Number(process.env.PORT || 4173);
const origin =
    process.env.PUBLIC_ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    `http://127.0.0.1:${port}`;
const originUrl = new URL(origin);
if (originUrl.origin !== origin || originUrl.username || originUrl.password)
    throw new Error(
        "PUBLIC_ORIGIN debe contener únicamente el origen del sitio.",
    );
if (
    operationalMode &&
    originUrl.protocol !== "https:" &&
    !["127.0.0.1", "localhost", "[::1]"].includes(originUrl.hostname)
)
    throw new Error("El modo de operación requiere HTTPS fuera de localhost.");
const map = {
    routingEnabled: Boolean(routingServiceUrl()),
    historicalFloodDefault: false,
    referenceLayers: false,
    bounds: resolveEmergencyScope({ level: 'COUNTRY', countryCode: 'PE' }).bounds,
    simulationOrigin: process.env.RETO21_SIMULATION_ORIGIN ? new URL(process.env.RETO21_SIMULATION_ORIGIN).origin : null,
    tileUrl:
        process.env.MAP_TILE_URL ||
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
        process.env.MAP_TILE_ATTRIBUTION ||
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
};
if (map.simulationOrigin && !/^https?:\/\//.test(map.simulationOrigin)) throw new Error('La instancia de ensayo requiere una dirección HTTP o HTTPS.');
const tileOrigin = new URL(map.tileUrl).origin;
if (
    !map.tileUrl.startsWith("https://") ||
    !["{z}", "{x}", "{y}"].every((p) => map.tileUrl.includes(p))
)
    throw new Error("MAP_TILE_URL debe ser HTTPS con {z}/{x}/{y}.");
const cookieFlags = `HttpOnly; SameSite=Strict; Path=/${originUrl.protocol === "https:" ? "; Secure" : ""}`;
const sessionName = port === 4173 ? "reto21_session" : `reto21_session_${port}`;
const sessionToken = (req) =>
    req.headers.cookie
        ?.split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith(`${sessionName}=`))
        ?.slice(sessionName.length + 1);
const store = openStore(dataDir, { allowCreate: !operationalMode });
const sessionStore = openSessionStore(dataDir);
const maintenance = startMaintenance(store, {
    backupDirectory: process.env.RETO21_BACKUP_DIR ? resolve(process.env.RETO21_BACKUP_DIR) : undefined,
    backupMinutes: Number(process.env.RETO21_BACKUP_MINUTES || 60),
    onMaintenance: () => sessionStore.prune(),
});
const initial = store.read();
if (initial.accessRetiredAt) throw new Error('Esta base conserva el historial anterior con los accesos retirados. Inicia la base nueva de .local/operation.');
if (!operationalMode && initial.simulatedOperations === false) throw new Error('Una base de operación real sólo puede abrirse en modo operation.');
// Account updates are read for every authenticated request; revocation never requires a restart.
if (operationalMode && process.env.RETO21_ACCOUNTS_FILE && !store.externalAccountsImported()) {
    const imported = readAccounts(resolve(process.env.RETO21_ACCOUNTS_FILE), initial.users);
    const existing = store.accounts();
    for (const user of imported) {
        const previous = existing.find(a => a.userId === user.id);
        if (user.active && (!previous || previous.passwordHash !== user.passwordHash || previous.email !== user.email || !previous.active))
            store.configureAccount({ userId: user.id, email: user.email, salt: user.salt, passwordHash: user.passwordHash, active: true }, { reason: 'Importación explícita de credenciales al iniciar' });
        else if (!user.active && previous?.active) store.configureAccount({ ...previous, active: false }, { reason: 'Desactivación durante importación de credenciales' });
    }
    store.markExternalAccountsImported();
}
if (operationalMode && !initial.bootstrap) configuredUsers(store.accounts(), initial.users);
if (initial.simulatedOperations !== false && applyVerifiedGeography(initial)) {
    await store.backup(join(dataDir, `before-geography-${Date.now()}.sqlite`));
    store.update(state => applyVerifiedGeography(state));
}
store.integrity();
const load = () => store.read();
const attempts = new AttemptLimits();
const accountWindow = 15 * 60_000;
const peerWindow = 60_000;
const peerLimit = 60;
setInterval(() => attempts.removeExpired(Date.now()), peerWindow).unref();

function enforceAttemptLimit(res, key, time, limit, message) {
    const attempt = attempts.current(key, time);
    if (!attempt || attempt.count < limit) return;
    res.setHeader('Retry-After', String(Math.ceil((attempt.until - time) / 1000)));
    throw new DomainError(message, 429);
}

function publicRateLimit(req, res, operation, limit = 12) {
    const key = `${operation}:${clientIp(req)}`, time = Date.now();
    enforceAttemptLimit(res, key, time, limit, 'Demasiados intentos. Vuelve a intentar en 15 minutos.');
    attempts.record(key, time, accountWindow);
}
function startSession(res, user) {
    const credential = operationalMode ? store.credential(user.id) : user;
    const token = sessionStore.create(user, credential, 8 * 3600_000);
    res.setHeader('Set-Cookie', `${sessionName}=${token}; ${cookieFlags}; Max-Age=28800`);
}
const json = (res, status, body, headOnly = false) => {
    const payload = Buffer.from(JSON.stringify(body));
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": payload.length,
        "Cache-Control": "no-store",
    });
    res.end(headOnly ? undefined : payload);
};
function queryUser(req, state) {
    const cookie = sessionToken(req);
    const session = sessionStore.get(cookie);
    if (!session) return null;
    const original = state ? state.users.find(user => user.id === session.userId) : store.user(session.userId);
    const credential = original?.active && (operationalMode ? store.credential(original.id) : original);
    if (!credential?.active || session.authVersion !== (original.authVersion ?? 0) || session.credential !== credential.passwordHash) {
        sessionStore.delete(cookie);
        return null;
    }
    return { ...original, ...credential };
}
const workspaceResponses = new ResponseCache(16 * 1024 * 1024);
const geographicResponses = new ResponseCache(24 * 1024 * 1024);
const publicResponses = new ResponseCache(12 * 1024 * 1024);
function workspaceEntry(user, screen, revision = store.revision()) {
    const reportId = screen.pathname.match(/^\/defensa-civil\/informes\/([^/]+)$/)?.[1];
    return workspaceResponses.get(`${user.id}:${revision}:${screen.pathname}${screen.search}`, () => {
        const scope = store.queryScope(user, reportId), geoVersion = store.geographyRevision(revision);
        return presentOperations({ ...projectWorkspace(scope, user, screen, revision, geoVersion, !operationalMode), map,
            demoMode: !operationalMode, simulatedOperations: scope.simulatedOperations !== false }, !operationalMode);
    });
}
const workspaceEvents = createWorkspaceEvents({
    revision: () => store.revision(),
    snapshot: (user, screen, revision) => workspaceFingerprint(workspaceEntry(user, screen, revision)),
    authenticate: queryUser,
    activeSession: req => Boolean(sessionStore.get(sessionToken(req))),
});
function authorizedDispatch(d, user, id) {
    return d.dispatches.find(x => x.id === id && (user.role === 'DC' || user.role === 'COM' && x.communeId === user.entityId ||
        user.role === 'ONG' && x.ngoId === user.entityId || user.role === 'BRI' && (x.brigadeId === user.entityId || x.pendingHandoff?.brigadeId === user.entityId)));
}
function geometryFor(d, user, parameters) {
    if (parameters.has('reportId')) {
        if (user.role !== 'DC') throw new DomainError('Recorrido archivado no disponible.', 404);
        const archived = d.reports.find(r => r.id === parameters.get('reportId'))?.dispatches.find(x => x.id === parameters.get('dispatchId'));
        const route = parameters.get('at') === 'withdrawal' ? archived?.routeAtWithdrawal : archived?.route;
        if (!route) throw new DomainError('No hay recorrido archivado.', 404);
        return route;
    }
    if (parameters.has('dispatchId')) {
        const dispatch = authorizedDispatch(d, user, parameters.get('dispatchId'));
        if (!dispatch) throw new DomainError('Despacho no disponible para esta cuenta.', 404);
        if (parameters.get('at') === 'withdrawal') {
            if (!dispatch.routeAtWithdrawal) throw new DomainError('Retiro sin recorrido archivado.', 404);
            return dispatch.routeAtWithdrawal;
        }
        return suggestedRoute(d, dispatch);
    }
    const [warehouseId, communeId, extra] = (parameters.get('scenarioId') ?? '').split(':');
    const warehouse = d.warehouses.find(w => w.id === warehouseId), commune = d.communes.find(c => c.id === communeId);
    const involved = new Set([...d.proposals, ...d.assignments.filter(a => a.ngoId === user.entityId)].map(p => p.requestId));
    const allowed = user.role === 'DC' || user.role === 'ONG' && warehouse?.ngoId === user.entityId && d.requests.some(r => involved.has(r.id) && r.communeId === communeId) ||
        user.role === 'BRI' && d.dispatches.some(x => x.warehouseId === warehouseId && x.communeId === communeId && authorizedDispatch(d, user, x.id));
    if (extra || !warehouse || !commune || !allowed) throw new DomainError('Recorrido no disponible para esta cuenta.', 404);
    return suggestedRoute(d, { warehouseId, communeId });
}
function routeEndpoints(d, user, input) {
    const actor = responderActor(d, user);
    if (actor.role !== 'BRI' || d.responderAccessVersion && !actor.brigadePermissions?.includes('transfers')) throw new DomainError('Tu cuenta no puede calcular recorridos de Brigada.', 403);
    if (Object.keys(input).some(key => !['dispatchId', 'leg', 'origin'].includes(key)) || typeof input.dispatchId !== 'string' || !['delivery', 'pickup'].includes(input.leg)) throw new DomainError('Indica el traslado y la etapa del recorrido.', 422);
    const dispatch = d.dispatches.find(row => row.id === input.dispatchId && row.brigadeId === actor.entityId);
    if (!dispatch) throw new DomainError('Traslado no disponible para esta brigada.', 404);
    const receipt = d.receipts.find(row => row.dispatchId === dispatch.id && row.final !== false);
    if (['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(dispatch.state) || receipt && !custodyLines(d, dispatch).some(line => line.quantity > 0)) throw new DomainError('Este traslado está cerrado. Consulta su recorrido registrado.', 409);
    const warehouse = d.warehouses.find(row => row.id === dispatch.warehouseId);
    const pickup = warehouse?.geography?.position ?? warehouse?.position;
    const target = dispatch.destination ?? d.requests.find(row => row.id === dispatch.requestId)?.destination ?? d.communes.find(row => row.id === dispatch.communeId);
    let origin = dispatch.originAtWithdrawal?.position ?? pickup, destination = target?.position;
    if (input.leg === 'pickup') {
        if (dispatch.withdrawnAt) throw new DomainError('La recogida ya fue registrada.', 409);
        origin = input.origin; destination = pickup;
    } else if (input.origin !== undefined) throw new DomainError('La etapa de entrega usa el origen registrado del traslado.', 422);
    if (!validRoutePoint(origin) || !validRoutePoint(destination)) throw new DomainError('Faltan coordenadas válidas para calcular el recorrido.', 422);
    return { origin, destination };
}
async function body(req) {
    let content = "";
    for await (const chunk of req) {
        content += chunk;
        if (content.length > 2000000)
            throw new DomainError("El envío es demasiado grande.", 413);
    }
    try {
        const value = JSON.parse(content || "{}");
        if (!value || typeof value !== "object" || Array.isArray(value))
            throw new Error();
        return value;
    } catch {
        throw new DomainError("El formulario no tiene un formato válido.", 400);
    }
}
const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".geojson": "application/geo+json; charset=utf-8",
};
const server = createServer(async (req, res) => {
    try {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        if (operationalMode && originUrl.protocol === "https:")
            res.setHeader("Strict-Transport-Security", "max-age=31536000");
        const url = new URL(req.url, `http://127.0.0.1:${port}`);
        if (url.pathname.startsWith("/api/")) {
            if (
                req.method !== "GET" &&
                req.method !== "HEAD" &&
                !allowsRequestOrigin(req, origin, port)
            )
                throw new DomainError("Origen no permitido.", 403);
            if (url.pathname === "/api/demo-accounts" && req.method === "GET")
                return json(
                    res,
                    200,
                    operationalMode
                        ? []
                        : accountDefinitions.map(
                              ({ id, entityId, active, ...u }) => u,
                          ),
                );
            if (url.pathname === "/api/health" && (req.method === "GET" || req.method === "HEAD"))
                return json(res, maintenance.status.failure ? 503 : 200, { ...store.health(), maintenance: { ok: !maintenance.status.failure } }, req.method === "HEAD");
            if (url.pathname === '/api/public-status' && (req.method === 'GET' || req.method === 'HEAD')) {
                const state = store.publicStatusSettings();
                const publicDemo = process.env.RETO21_PUBLIC_DEMO === 'true' && state.publicDemoVersion === 1 && state.trainingWorkspace === true;
                const { ADMIN: _hiddenAdmin, DC: _hiddenDc, ...publicDemoAccounts } = publicDemoUsernames;
                return json(res, 200, { trainingWorkspace: state.trainingWorkspace === true, setupPending: Boolean(state.bootstrap), registrationEnabled: Boolean(state.communityAccessVersion && !state.bootstrap), usernameAccess: identityEnabled(state), ...(publicDemo ? { publicDemo: true, demoUsernames: publicDemoAccounts } : {}), ...(state.bootstrap?.username ? { setupUsername: state.bootstrap.username } : {}) }, req.method === 'HEAD');
            }
            if (url.pathname === '/api/public/summary' && (req.method === 'GET' || req.method === 'HEAD')) {
                const revision = store.revision();
                const entry = publicResponses.get(`summary:${revision}`, () => buildPublicSummary(store.publicLedgerSnapshot()));
                return sendCachedJson(req, res, entry, { publicCache: true, maxAge: 15, swr: 60 });
            }
            if (url.pathname === '/api/public/cases' && (req.method === 'GET' || req.method === 'HEAD')) {
                const revision = store.revision();
                const rawStage = url.searchParams.get('stage') || 'all';
                const stage = ALLOWED_CASE_STAGES.has(rawStage) ? rawStage : 'all';
                const emergencyId = (url.searchParams.get('emergencyId') || '').slice(0, 64);
                const q = (url.searchParams.get('q') || '').trim().slice(0, 60);
                const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
                const pageSize = Math.min(48, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') || '12', 10) || 12));
                const cacheKey = `cases:${revision}:${stage}:${emergencyId}:${q.toLowerCase()}:${page}:${pageSize}`;
                const entry = publicResponses.get(cacheKey, () => queryPublicCases(store.publicLedgerSnapshot(), { stage, emergencyId, q, page, pageSize }));
                return sendCachedJson(req, res, entry, { publicCache: true, maxAge: 15, swr: 60 });
            }
            const trackMatch = url.pathname.match(/^\/api\/public\/track\/([^/]+)$/);
            if (trackMatch && (req.method === 'GET' || req.method === 'HEAD')) {
                const missKey = `public-track-miss:${clientIp(req)}`;
                enforceAttemptLimit(res, missKey, Date.now(), 30, 'Demasiadas consultas de códigos inválidos. Vuelve a intentar en unos minutos.');
                let code;
                try { code = decodeURIComponent(trackMatch[1]).trim().toUpperCase(); } catch {
                    attempts.record(missKey, Date.now(), accountWindow);
                    throw new DomainError('Código de seguimiento inválido.', 400);
                }
                if (!code || code.length > 40) {
                    attempts.record(missKey, Date.now(), accountWindow);
                    throw new DomainError('Código de seguimiento inválido.', 400);
                }
                const revision = store.revision();
                const snapshot = store.publicLedgerSnapshot();
                const tracking = buildPublicTracking(snapshot, code);
                if (!tracking) {
                    attempts.record(missKey, Date.now(), accountWindow);
                    throw new DomainError('No encontramos una solicitud o entrega con ese código verificable.', 404);
                }
                const entry = publicResponses.get(`track:${revision}:${tracking.code}:${tracking.focusedDispatchCode ?? ''}`, () => tracking);
                return sendCachedJson(req, res, entry, { publicCache: true, maxAge: 15, swr: 60 });
            }
            if (url.pathname === '/api/public/transactions' && (req.method === 'GET' || req.method === 'HEAD')) {
                const revision = store.revision();
                const rawCategory = url.searchParams.get('category') || 'all';
                const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'all';
                const emergencyId = (url.searchParams.get('emergencyId') || '').slice(0, 64);
                const q = (url.searchParams.get('q') || '').trim().slice(0, 60);
                const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
                const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));
                const format = url.searchParams.get('format') || 'json';
                if (format === 'csv') {
                    publicRateLimit(req, res, 'public-csv', 20);
                    const csvEntry = publicResponses.get(`csv:${revision}:${category}:${emergencyId}:${q.toLowerCase()}`, () => {
                        const result = queryPublicTransactions(store.publicLedgerSnapshot(), { category, emergencyId, q, page: 1, pageSize: 100 });
                        return { csv: transactionsToCsv(result.csvRows) };
                    });
                    const csv = Buffer.from(JSON.parse(csvEntry.json).csv, 'utf8');
                    res.writeHead(200, {
                        'Content-Type': 'text/csv; charset=utf-8',
                        'Content-Length': csv.length,
                        'Content-Disposition': 'attachment; filename="alivia-transacciones.csv"',
                        'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
                        Vary: 'Accept-Encoding',
                    });
                    return res.end(req.method === 'HEAD' ? undefined : csv);
                }
                const cacheKey = `tx:${revision}:${category}:${emergencyId}:${q.toLowerCase()}:${page}:${pageSize}`;
                const entry = publicResponses.get(cacheKey, () => {
                    const { csvRows, ...payload } = queryPublicTransactions(store.publicLedgerSnapshot(), { category, emergencyId, q, page, pageSize });
                    return payload;
                });
                return sendCachedJson(req, res, entry, { publicCache: true, maxAge: 15, swr: 60 });
            }
            if (url.pathname.startsWith('/api/territory/') && req.method === 'GET') {
                const geometryCode = url.pathname.match(/^\/api\/territory\/district\/([0-9]{6})$/)?.[1];
                if (geometryCode) return sendCachedJson(req, res, geographicResponses.get(`administrative:${administrativeMetadata.version}:${geometryCode}`, () => districtGeometry(geometryCode)));
                const level = url.pathname.match(/^\/api\/territory\/(departments|provinces|districts)$/)?.[1];
                if (!level) throw new DomainError('Recurso territorial no disponible.', 404);
                const parent = url.searchParams.get('parent');
                return sendCachedJson(req, res, geographicResponses.get(`administrative:${administrativeMetadata.version}:${level}:${parent}`, () => administrativeList(level, parent)));
            }
            if (['/api/setup', '/api/register'].includes(url.pathname) && req.method === 'POST') {
                publicRateLimit(req, res, url.pathname);
                if (!operationalMode) throw new DomainError('El registro de comunidades requiere una base operativa limpia.', 409);
                const input = await body(req);
                const hashed = typeof input.password === 'string' && input.password.length >= 12 && input.password.length <= 128
                    ? await passwordRecordAsync(input.password)
                    : null;
                const result = store.enroll(state => url.pathname === '/api/setup' ? activateAdministrator(state, input, hashed) : registerIdentity(state, input, hashed));
                startSession(res, store.user(result.user.id));
                return json(res, 201, result);
            }
            if (url.pathname === '/api/invitations/preview' && req.method === 'POST') {
                publicRateLimit(req, res, 'invitation-preview', 30);
                const input = await body(req), state = load(), invite = findInvitation(state, input.token);
                return json(res, 200, { email: invite.email, username: invite.username, accessType: invite.accessType, targetUserId: invite.targetUserId, kind: invite.kind, communeName: state.communes.find(c => c.id === invite.communeId)?.name ?? null, ngoName: state.ngos.find(n => n.id === invite.ngoId)?.name ?? null, brigadeName: state.brigades.find(b => b.id === invite.brigadeId)?.name ?? null, expiresAt: invite.expiresAt });
            }
            if (url.pathname === "/api/login" && req.method === "POST") {
                const ip = clientIp(req);
                const peerKey = `login-peer:${ip}`;
                const peerMessage = 'Demasiados intentos desde esta conexión. Vuelve a intentar en un minuto.';
                enforceAttemptLimit(res, peerKey, Date.now(), peerLimit, peerMessage);
                const input = await body(req), time = Date.now();
                enforceAttemptLimit(res, peerKey, time, peerLimit, peerMessage);
                const usernameMode = identityEnabled(store.publicStatusSettings()), username = normalizeUsername(input.username);
                const explicitAccessType = input.accessType !== undefined && input.accessType !== null && input.accessType !== '';
                if (typeof input.password !== 'string' || input.password.length > 128 || (usernameMode ? !validUsername(username) || (explicitAccessType && !accessTypes.includes(input.accessType)) : typeof input.email !== 'string' || input.email.length > 254))
                    throw new DomainError(usernameMode ? 'Indica usuario y contraseña válidos.' : 'Correo y contraseña deben tener formato válido.', 422);
                const email = String(input.email ?? "")
                        .trim()
                        .toLowerCase(),
                    key = usernameMode ? `${ip}:${explicitAccessType ? input.accessType : 'unified'}:${username}` : `${ip}:${email}`;
                enforceAttemptLimit(res, key, time, 8, 'Demasiados intentos. Vuelve a intentar en 15 minutos.');
                let user = null;
                if (usernameMode && !explicitAccessType) {
                    const candidates = store.lookupLoginCandidates({ username, operationalMode });
                    const matched = [];
                    for (const candidate of candidates) {
                        if (await validPasswordAsync(candidate, input.password)) matched.push(candidate);
                    }
                    if (matched.length > 1) {
                        throw new DomainError('Este usuario corresponde a más de una cuenta. Contacta al administrador.', 409);
                    }
                    user = matched[0] ?? null;
                } else {
                    const found = store.lookupLoginUser({ usernameMode, accessType: input.accessType, username, email, operationalMode });
                    if (await validPasswordAsync(found, input.password)) user = found;
                }
                if (!user) {
                    attempts.record(key, time, accountWindow);
                    attempts.record(peerKey, time, peerWindow);
                    throw new DomainError(
                        usernameMode ? 'Usuario o contraseña incorrectos, o cuenta inactiva.' : 'Correo o contraseña incorrectos, o cuenta inactiva.',
                        401,
                    );
                }
                attempts.clear(key);
                let identity = publicUser(user);
                if (usernameMode) {
                    const selected = explicitAccessType
                        ? store.selectUserLoginContext(user.id, input.accessType)
                        : store.selectPrimaryLoginContext(user.id);
                    if (!selected) throw new DomainError('Usuario o contraseña incorrectos, o cuenta inactiva.', 401);
                    user = selected.user;
                    identity = selected.identity;
                }
                const previousToken = sessionToken(req);
                if (previousToken) sessionStore.delete(previousToken);
                startSession(res, user);
                return json(res, 200, { user: identity });
            }
            const optimizedRead = req.method === 'GET' && (url.pathname === '/api/session' || url.pathname === '/api/workspace' || url.pathname === '/api/workspace-events' || url.pathname.startsWith('/api/geography/') || /^\/api\/receipts\/[^/]+\/evidence$/.test(url.pathname));
            if (optimizedRead) {
                const user = queryUser(req);
                if (!user) throw new DomainError('La sesión venció. Inicia sesión para continuar.', 401);
                if (url.pathname === '/api/session') return json(res, 200, { user: user.identityVersion ? publicIdentity(store.queryScope(user), user) : publicUser(user) });
                if (url.pathname === '/api/workspace-events') {
                    if (!allowsRequestOrigin(req, origin, port)) throw new DomainError('Origen no permitido.', 403);
                    const screen = workspaceLocation(url.searchParams.get('screen'), user);
                    if (!workspaceEvents.subscribe(req, res, user, screen))
                        return json(res, 503, { error: 'La conexión de avisos no está disponible. La bandeja seguirá comprobándose.' });
                    return;
                }
                if (url.pathname === '/api/workspace') {
                    const screen = workspaceLocation(url.searchParams.get('screen'), user);
                    return sendCachedJson(req, res, workspaceEntry(user, screen));
                }
                if (url.pathname === '/api/geography/catalog') return sendCachedJson(req, res, geographicResponses.get('reference-catalog', () => ({ ...territory, collectionSites: operations.sites, flood: floodMetadata })));
                if (url.pathname === '/api/geography/flood-2017') {
                    let bounds;
                    try { bounds = parseMapBounds(url.searchParams.get('bbox')); } catch (error) { throw new DomainError(error.message, 422); }
                    const limit = Number(url.searchParams.get('limit') || 6000);
                    if (!Number.isSafeInteger(limit) || limit < 100 || limit > 6000) throw new DomainError('Nivel de detalle inválido.', 422);
                    return sendCachedJson(req, res, geographicResponses.get(`flood:${limit}:${bounds.join(',')}`, () => floodInBounds(bounds, limit)));
                }
                if (url.pathname === '/api/geography/route') {
                    const scope = store.queryScope(user, url.searchParams.get('reportId'));
                    const geometry = geometryFor(scope, user, url.searchParams); // Recheck ownership even on cache hit.
                    return sendCachedJson(req, res, geographicResponses.get(`route:${user.id}:${store.geographyRevision()}:${url.search}`, () => !operationalMode && url.searchParams.get("at") !== "withdrawal" ? presentRoute(geometry) : geometry));
                }
                const evidenceId = url.pathname.match(/^\/api\/receipts\/([^/]+)\/evidence$/)?.[1];
                if (evidenceId) {
                    const scope = store.queryScope(user), receipt = scope.receipts.find(r => r.dispatchId === evidenceId && r.communeId === user.entityId);
                    const match = receipt?.evidence?.data?.match(/^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,(.*)$/);
                    if (user.role !== 'COM' || !match) throw new DomainError('Evidencia no disponible para esta cuenta.', 404);
                    const buffer = Buffer.from(match[2], 'base64');
                    res.writeHead(200, { 'Content-Type': match[1], 'Content-Length': buffer.length, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(receipt.evidence.name)}` });
                    return res.end(buffer);
                }
                throw new DomainError('Recurso no encontrado.', 404);
            }
            if (url.pathname === "/api/action" && req.method === "POST") {
                if (!queryUser(req)) throw new DomainError("La sesión venció. Inicia sesión para continuar.", 401);
                const input = await body(req);
                const requestKey = req.headers["x-request-id"];
                if (!requestKey || !/^[a-zA-Z0-9-]{8,100}$/.test(requestKey))
                    throw new DomainError(
                        "Falta el identificador del envío.",
                        400,
                    );
                const serialized = JSON.stringify(input);
                const signature = `sha256:${createHash('sha256').update(serialized).digest('hex')}`;
                const result = store.update(fresh => {
                    const freshUser = queryUser(req, fresh);
                    if (!freshUser) throw new DomainError("La sesión venció.", 401);
                    const expectedOperation = req.headers['x-operation'];
                    if (expectedOperation && expectedOperation !== fresh.operationId)
                        throw new DomainError('La base de trabajo cambió. Actualiza antes de preparar una nueva operación.', 409);
                    const previous = fresh.commands[requestKey];
                    if (previous) {
                        if (previous.userId !== freshUser.id)
                            throw new DomainError("Envío no autorizado.", 403);
                        if (previous.signature !== signature && previous.signature !== serialized)
                            throw new DomainError(
                                "El identificador pertenece a otro envío. Actualiza y vuelve a revisar.",
                                409,
                            );
                        return previous.result;
                    }
                    const expectedWorkspace = req.headers['x-workspace'];
                    if (expectedWorkspace && expectedWorkspace !== `${freshUser.role}:${freshUser.entityId}`)
                        throw new DomainError('Tu espacio de trabajo cambió. Actualiza y revisa la operación antes de enviarla.', 409);
                    checkEmergencyContext(fresh, input.type, input.payload ?? {}, req.headers['x-emergency']);
                    const result = execute(
                        fresh,
                        freshUser,
                        input.type,
                        storagePayload(fresh, input.type, input.payload ?? {}, !operationalMode),
                    );
                    fresh.commands[requestKey] = {
                        committedAt: new Date().toISOString(),
                        userId: freshUser.id,
                        signature,
                        result,
                    };
                    return result;
                });
                return json(res, 200, result);
            }
            if (url.pathname === "/api/logout" && req.method === "POST") {
                if (!queryUser(req)) throw new DomainError("La sesión venció. Inicia sesión para continuar.", 401);
                sessionStore.delete(sessionToken(req));
                res.setHeader(
                    "Set-Cookie",
                    `${sessionName}=; ${cookieFlags}; Max-Age=0`,
                );
                return json(res, 200, { ok: true });
            }
            if (url.pathname === "/api/diagnostics" && req.method === "GET") {
                const currentUser = queryUser(req);
                if (!currentUser) throw new DomainError("La sesión venció. Inicia sesión para continuar.", 401);
                if (currentUser.role !== 'DC') throw new DomainError('Diagnóstico reservado a supervisión.', 403);
                return json(res, 200, { database: store.integrity(), maintenance: maintenance.status, simulatedOperations: store.simulatedOperations() });
            }
            const commandMatch = url.pathname.match(/^\/api\/commands\/([a-zA-Z0-9-]{8,100})$/);
            if (commandMatch && req.method === "GET") {
                const currentUser = queryUser(req);
                if (!currentUser) throw new DomainError("La sesión venció. Inicia sesión para continuar.", 401);
                const command = store.commandRecord(commandMatch[1]);
                if (!command || command.userId !== currentUser.id) throw new DomainError("Envío no encontrado para esta cuenta.", 404);
                return json(res, 200, { result: command.result, committedAt: command.committedAt ?? null });
            }
            if (url.pathname === "/api/sessions/revoke" && req.method === "POST") {
                const currentUser = queryUser(req);
                if (!currentUser) throw new DomainError("La sesión venció. Inicia sesión para continuar.", 401);
                store.revokeSessions(currentUser.id, currentUser.name, 'Cierre de todas mis sesiones');
                sessionStore.deleteByUser(currentUser.id);
                return json(res, 200, { message: 'Sesiones revocadas.' });
            }
            const d = load(),
                user = queryUser(req, d);
            if (!user)
                throw new DomainError(
                    "La sesión venció. Inicia sesión para continuar.",
                    401,
                );
            if (url.pathname === '/api/geography/route' && req.method === 'POST') {
                const input = await body(req), endpoints = routeEndpoints(d, user, input);
                if (!map.routingEnabled) throw new DomainError('El cálculo vial no está configurado en esta instalación.', 503);
                publicRateLimit(req, res, `road-route:${user.id}`, 12);
                let route;
                try { route = await calculateRoadRoute(endpoints.origin, endpoints.destination); }
                catch { throw new DomainError('No se pudo consultar el servicio vial. Las ubicaciones siguen disponibles; puedes reintentar.', 503); }
                const current = queryUser(req);
                if (!current) throw new DomainError('La sesión venció. Inicia sesión para continuar.', 401);
                const latest = routeEndpoints(load(), current, input);
                if (JSON.stringify(latest) !== JSON.stringify(endpoints)) throw new DomainError('Las ubicaciones cambiaron. Actualiza el traslado antes de calcular nuevamente.', 409);
                workspaceResponses.clear(); geographicResponses.clear();
                return json(res, 200, route);
            }
            if (url.pathname === "/api/state" && req.method === "GET")
                return json(res, 200, presentOperations({
                    ...view(d, user),
                    map,
                    demoMode: !operationalMode,
                    simulatedOperations: d.simulatedOperations !== false,
                }, !operationalMode));
            const reportMatch = url.pathname.match(
                /^\/api\/defensa\/reports\/(community|receipt|route|final)\/([^/]+)\.pdf$/,
            );
            if (
                (reportMatch || url.pathname === "/api/defensa/routes.xlsx") &&
                req.method === "GET"
            ) {
                if (user.role !== "DC")
                    throw new DomainError(
                        "Descarga reservada a Defensa Civil.",
                        403,
                    );
                const visible = presentOperations({
                    ...view(d, user),
                    simulatedOperations: d.simulatedOperations !== false,
                }, !operationalMode);
                let buffer, filename;
                if (reportMatch) {
                    const [, type, id] = reportMatch;
                    const collection =
                        type === "community"
                            ? visible.requests
                            : type === "receipt"
                              ? visible.receipts
                              : type === "route"
                                ? visible.dispatches
                                : visible.reports;
                    const item = collection.find(
                        (x) =>
                            (type === "receipt" ? x.dispatchId : x.id) === id,
                    );
                    if (!item)
                        throw new DomainError("Reporte no encontrado.", 404);
                    const generate = {
                        community: communityReport,
                        receipt: receiptReport,
                        route: routeReport,
                        final: finalReport,
                    }[type];
                    buffer = await generate(visible, item);
                    const code =
                        type === "receipt"
                            ? visible.dispatches.find(
                                  (x) => x.id === item.dispatchId,
                              ).code
                            : item.code;
                    filename = `${code}-${{ community: "comunidad", receipt: "recepcion", route: "ruta", final: "informe-final" }[type]}.pdf`;
                } else {
                    const eventContext = url.searchParams.get('context') === 'open' ? 'all' : url.searchParams.get('context');
                    if (eventContext && !['all', 'active', 'none'].includes(eventContext)) throw new DomainError('Filtro de emergencia inválido.', 422);
                    const filters = [
                        ["communeId", visible.communes],
                        ["brigadeId", visible.brigades],
                        ["dispatchId", visible.dispatches],
                        ["emergencyId", visible.emergencies],
                        ["state", ["AUTORIZADO", "EN_TRANSITO", "LLEGADA_REGISTRADA", "INTERRUMPIDO", "RETIRO_IMPOSIBLE", "DEVUELTO", "CONCILIADO", "CANCELADO"].map(id => ({ id }))],
                    ];
                    for (const [key, entities] of filters)
                        if (
                            url.searchParams.has(key) &&
                            !entities.some(
                                (x) => x.id === url.searchParams.get(key),
                            )
                        )
                            throw new DomainError(
                                "Filtro de rutas no válido.",
                                422,
                            );
                    for (const flag of ['attention', 'pendingReceipt']) if (url.searchParams.has(flag) && url.searchParams.get(flag) !== '1') throw new DomainError('Filtro de rutas no válido.', 422);
                    const dispatches = visible.dispatches.filter((x) =>
                        (!eventContext || requestInEmergencyContext({ ...d, emergencyContext: eventContext }, visible.requests.find(r => r.id === x.requestId))) &&
                        (!url.searchParams.has('attention') || dispatchNeedsAttention(x, visible.receipts)) &&
                        (!url.searchParams.has('pendingReceipt') || !visible.receipts.some(r => r.dispatchId === x.id && r.final !== false)) && filters.every(
                            ([key]) =>
                                !url.searchParams.has(key) ||
                                (key === "dispatchId"
                                    ? x.id
                                    : key === "emergencyId"
                                      ? visible.requests.find(
                                            (r) => r.id === x.requestId,
                                        ).emergencyId
                                      : x[key]) === url.searchParams.get(key),
                        ),
                    );
                    if (!dispatches.length)
                        throw new DomainError(
                            "No hay rutas con estos filtros.",
                            404,
                        );
                    buffer = await routesWorkbook(visible, dispatches);
                    filename =
                        dispatches.length === 1
                            ? `${dispatches[0].code}-ruta.xlsx`
                            : "rutas-brigadas.xlsx";
                }
                const excel = !reportMatch;
                res.writeHead(200, {
                    "Content-Type": excel
                        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        : "application/pdf",
                    "Content-Disposition": `attachment; filename="${filename}"`,
                    "Cache-Control": "no-store",
                });
                return res.end(buffer);
            }
            const match = url.pathname.match(
                /^\/api\/receipts\/([^/]+)\/(manifest\.xlsx|acta\.pdf)$/,
            );
            if (match && req.method === "GET") {
                const receipt = d.receipts.find(
                    (r) =>
                        r.dispatchId === match[1] &&
                        r.communeId === user.entityId,
                );
                if (user.role !== "COM" || !receipt || receipt.final === false)
                    throw new DomainError(
                        "Documento no disponible para esta cuenta.",
                        404,
                    );
                const dispatch = d.dispatches.find(
                        (x) => x.id === receipt.dispatchId,
                    ),
                    excel = match[2] === "manifest.xlsx";
                const presented = presentOperations(d, !operationalMode),
                    presentedDispatch = presented.dispatches.find(x => x.id === dispatch.id),
                    presentedReceipt = presented.receipts.find(x => x.id === receipt.id);
                const buffer = excel
                    ? await manifest(presented, presentedDispatch, presentedReceipt)
                    : await deliveryAct(presented, presentedDispatch, presentedReceipt);
                res.writeHead(200, {
                    "Content-Type": excel
                        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        : "application/pdf",
                    "Content-Disposition": `attachment; filename="${dispatch.code}-${excel ? "manifiesto.xlsx" : "acta.pdf"}"`,
                    "Cache-Control": "no-store",
                });
                return res.end(buffer);
            }
            throw new DomainError("Recurso no encontrado.", 404);
        }
        if (req.method !== "GET" && req.method !== "HEAD")
            throw new DomainError("Método no permitido.", 405);
        const dist = join(root, "dist");
        let file = resolve(dist, `.${decodeURIComponent(url.pathname)}`);
        if (!file.startsWith(`${dist}/`) && file !== dist)
            throw new DomainError("Recurso no encontrado.", 404);
        if (!existsSync(file) || !extname(file))
            file = join(dist, "index.html");
        if (!existsSync(file))
            return json(res, 503, {
                error: "Ejecuta npm run build para preparar el prototipo.",
            });
        const asset = staticAsset(file, originUrl.origin), buffer = asset.gzip && acceptsGzip(req.headers['accept-encoding']) ? asset.gzip : asset.body;
        res.setHeader('ETag', asset.etag);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', /\/assets\/[^/]+-[\w-]+\./.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
        if (req.headers['if-none-match'] === asset.etag) { res.writeHead(304); return res.end(); }
        if (buffer === asset.gzip) res.setHeader('Content-Encoding', 'gzip');
        res.writeHead(200, {
            "Content-Type": types[extname(file)] || "application/octet-stream",
            "Content-Length": buffer.length,
            "Content-Security-Policy": `default-src 'self'; img-src 'self' data: blob: ${tileOrigin}; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`,
        });
        res.end(req.method === "HEAD" ? undefined : buffer);
    } catch (error) {
        if (error instanceof DomainError)
            return json(res, error.status, {
                error: error.message,
                fields: error.fields,
            });
        console.error(JSON.stringify({ event: "request_failed", code: error.code ?? "INTERNAL_ERROR" }));
        json(res, error.code?.startsWith("SQLITE") ? 503 : 500, {
            error: "No se pudo confirmar el resultado. Actualiza la bandeja antes de reintentar.",
        });
    }
}).listen(
    port,
    process.env.HOST ||
        (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
    () =>
        console.log(
            `Prototipo local: http://127.0.0.1:${port}\nDatos persistidos en ${store.path}`,
        ),
);
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 65_000;
for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => {
        workspaceEvents.close();
        server.close(async () => { await maintenance.stop(); sessionStore.close(); store.close(); process.exit(0); });
    });
