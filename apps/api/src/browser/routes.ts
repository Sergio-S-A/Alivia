import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import * as c from '@alivia/contracts/api';
import {
  ApiError,
  fail,
  required,
  transaction,
  type Pool,
  type PoolClient,
} from '../infra/database.ts';
import {
  createExportLimiter,
  createLoginGuard,
  hashIdentifier,
  type ExportLimiter,
  type LoginGuard,
} from '../infra/security.ts';
import {
  createPublicCache,
  etagMatches,
  readPublicStamp,
  readWorkspaceStamp,
  weakEtag,
  type PublicReadCache,
  type WorkspaceStamp,
} from '../infra/read-cache.ts';
import type { ObjectStorage } from '../infra/storage.ts';
import * as identity from '../modules/identity/repository.ts';
import * as notifications from '../modules/notifications/repository.ts';
import { idempotent } from '../modules/audit/repository.ts';
import { queryAdminActivity } from '../modules/audit/activity.ts';
import {
  ACTIVITY_EXPORT_LIMIT,
  activityExportFilename,
  buildAdminActivityExcel,
  buildAdminActivityPdf,
} from '../modules/audit/activity-export.mjs';
import { need, requireRootAdmin, type Actor } from '../modules/identity/permissions.ts';
import { signedDownload } from '../modules/receipts/repository.ts';
import {
  locatePeruPoint,
  peruBounds,
  searchPeruTerritory,
} from '../modules/territory/repository.ts';
import { receiptDocument } from '../modules/transparency/read.ts';
import {
  publicTransactionsToCsv,
  queryPublicCasesSql,
  queryPublicMovementsExportSql,
  queryPublicMovementsSql,
  queryPublicSummarySql,
  queryPublicTrackingSql,
  queryPublicTransactionsSql,
} from '../modules/transparency/public-web.ts';
import {
  PUBLIC_EXPORT_LIMIT,
  PUBLIC_PDF_MOVEMENTS_LIMIT,
  PUBLIC_PDF_TRACK_LOG_LIMIT,
  buildPublicMovementsExcel,
  buildPublicMovementsPdf,
  buildPublicTrackExcel,
  buildPublicTrackPdf,
  publicMovementsExportFilename,
  publicTrackExportFilename,
} from '../modules/transparency/public-export.mjs';
import {
  browserCommand,
  browserInput,
  isInvitationCommand,
  prepareActionEvidence,
} from './commands.ts';
// @ts-expect-error The browser projection shares the established browser directory model.
import { browserInstallation, browserUser, directoryScope } from './directory.mjs';
// @ts-expect-error Projected PostgreSQL records use the existing browser response shape.
import { emptyLogisticsScope, logisticsScope } from './logistics.mjs';
// @ts-expect-error Both stores use the same role and screen projection.
import { projectWorkspace, workspaceLocation } from '../workspace.mjs';
// @ts-expect-error Both stores use the same administrative catalog payload.
import { administrativeList, districtGeometry } from '../administrative-territory.mjs';
// @ts-expect-error Decoupled route projection without legacy SQLite command executors.
import { suggestedRoute } from './projection.mjs';
// @ts-expect-error Road routing uses the existing optional service.
import { calculateRoadRoute, routingServiceUrl } from '../route-service.mjs';

interface BrowserOptions {
  pool: Pool;
  origin: string;
  invitationSecret: string;
  storage?: ObjectStorage;
  setupToken?: string;
  adminUsername?: string;
  publicCache?: PublicReadCache;
  loginGuard?: LoginGuard;
  exportLimiter?: ExportLimiter;
}

const commandSchema = z.strictObject({ type: z.string().regex(/^[A-Z_]{1,96}$/), payload: c.row });
const token = (request: FastifyRequest) => request.cookies[identity.sessionCookie];
const workspace = (actor: Actor) => `${actor.role}:${actor.organizationId}`;
const readOnly = <T>(pool: Pool, run: (db: PoolClient) => Promise<T>) =>
  transaction(pool, async (db) => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return run(db);
  });
const rate = (
  max: number,
  timeWindow = '1 minute',
  keyGenerator?: (req: FastifyRequest) => string,
) => ({
  config: { rateLimit: { max, timeWindow, ...(keyGenerator ? { keyGenerator } : {}) } },
});
const PUBLIC_JSON_CACHE_CONTROL = 'public, max-age=15, stale-while-revalidate=30';
const TERRITORY_CACHE_CONTROL = 'public, max-age=86400';
const pointSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});
const isoDateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Fecha inválida.')
  .optional();

const casesQueryShape = z.object({
  page: c.pagination.shape.page,
  pageSize: z.coerce.number().int().min(1).max(48).optional(),
  q: z.string().trim().max(60).optional(),
  stage: z.enum(['all', 'open', 'transit', 'delivered']).optional(),
  department: c.departmentCode.optional(),
  sort: z.enum(['recent', 'oldest', 'updated']).optional(),
  from: isoDateParam,
  to: isoDateParam,
});

const transactionsQueryShape = z.object({
  page: c.pagination.shape.page,
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  q: z.string().trim().max(60).optional(),
  category: z
    .enum(['all', 'solicitudes', 'aportes', 'reservas', 'traslados', 'entregas', 'incidencias'])
    .optional(),
  department: c.departmentCode.optional(),
  sort: z.enum(['recent', 'oldest']).optional(),
  from: isoDateParam,
  to: isoDateParam,
  format: z.enum(['csv', 'xlsx', 'pdf']).optional(),
});

const trackExportQuery = z
  .object({
    format: z.enum(['pdf', 'xlsx']).default('pdf'),
    sort: z.enum(['oldest', 'recent']).default('oldest'),
  })
  .strict();

const movementQuery = z
  .object({
    page: c.pagination.shape.page,
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
    sort: z.enum(['oldest', 'recent']).optional(),
    dispatch: z
      .string()
      .toUpperCase()
      .regex(/^ENV-(?:[0-9A-HJKMNP-TV-Z]{8,10}|[A-HJ-NP-Z2-9]{6})$/)
      .optional(),
  })
  .strict();

function normalizeDateRange(from?: string, to?: string) {
  if (from && to && from > to) return { from: to, to: from };
  return { from: from ?? '', to: to ?? '' };
}

export function browserRoutes(app: FastifyInstance, options: BrowserOptions) {
  const { pool, origin, invitationSecret: secret, storage, setupToken } = options;
  const publicCache = options.publicCache ?? createPublicCache();
  const loginGuard = options.loginGuard ?? createLoginGuard();
  const exportLimiter = options.exportLimiter ?? createExportLimiter();
  const invalidatePublic = () => {
    publicCache.invalidate();
    exportLimiter.invalidate();
  };
  const cookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: new URL(origin).protocol === 'https:',
    maxAge: identity.sessionMaxAge,
  };
  const map = {
    bounds: peruBounds,
    tileUrl: process.env.MAP_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      process.env.MAP_TILE_ATTRIBUTION ??
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    routingEnabled: Boolean(routingServiceUrl()),
  };
  const useActor = (request: FastifyRequest) => identity.readSession(pool, token(request));
  const scope = async (db: PoolClient, actor: Actor, screenUrl?: URL) => {
    const pathname = screenUrl?.pathname ?? '';
    const includeLogistics =
      actor.role !== 'ADMIN' && actor.role !== 'PENDING' && pathname !== '/acceso-denegado';
    const logistics = includeLogistics
      ? await logisticsScope(db, actor, { screenUrl })
      : emptyLogisticsScope();
    const directory = await directoryScope(db, actor, secret, { screenUrl, logistics });
    return { ...directory, ...logistics };
  };
  const sendPublicJson = async (
    request: FastifyRequest,
    reply: FastifyReply,
    cacheKey: string,
    queryFn: (db: PoolClient) => Promise<unknown>,
    notFoundMessage?: string,
  ) => {
    const result = await publicCache.serve(cacheKey, request.headers['if-none-match'], pool, () =>
      readOnly(pool, async (db) => {
        const stamp = await readPublicStamp(db);
        const payload = await queryFn(db);
        if (!payload) return null;
        return { payload, stamp };
      }),
    );
    if (result.status === 'not_found') fail(404, notFoundMessage ?? 'Recurso no disponible.');
    reply
      .type('application/json; charset=utf-8')
      .header('Cache-Control', PUBLIC_JSON_CACHE_CONTROL)
      .header('ETag', result.etag);
    if (result.status === 'not_modified') return reply.code(304).send();
    return reply.send(result.body);
  };
  const sendStaticJson = (
    request: FastifyRequest,
    reply: FastifyReply,
    payload: unknown,
    cacheControl: string,
  ) => {
    const body = JSON.stringify(payload);
    const etag = weakEtag(body);
    reply
      .type('application/json; charset=utf-8')
      .header('Cache-Control', cacheControl)
      .header('ETag', etag);
    if (etagMatches(request.headers['if-none-match'], etag)) return reply.code(304).send();
    return reply.send(body);
  };
  const workspaceEtag = (
    stamp: WorkspaceStamp,
    day: string,
    path: string,
    user: ReturnType<typeof browserUser>,
    contexts: Actor['contexts'],
  ) =>
    weakEtag(
      JSON.stringify({
        v: 2,
        stamp,
        day,
        path,
        user,
        contexts,
        routingEnabled: map.routingEnabled,
      }),
    );

  app.get('/api/live', async () => ({ ok: true }));
  app.get('/api/health', async () => {
    await browserInstallation(pool);
    return { ok: true };
  });
  app.get('/api/public-status', async () => {
    const setupPending =
      Boolean(setupToken) &&
      !(await pool.query('SELECT FROM identity.users WHERE admin LIMIT 1')).rowCount;
    return {
      usernameAccess: true,
      registrationEnabled: !setupPending,
      setupPending,
      trainingWorkspace: false,
    };
  });
  app.get('/api/public/summary', rate(90), (request, reply) =>
    sendPublicJson(request, reply, 'summary', queryPublicSummarySql),
  );
  app.get('/api/public/cases', rate(90), (request, reply) => {
    const query = browserInput(casesQueryShape, request.query);
    const { from, to } = normalizeDateRange(query.from, query.to);
    const key = `cases:${JSON.stringify({
      page: query.page,
      pageSize: query.pageSize ?? 12,
      q: (query.q ?? '').toLowerCase(),
      stage: query.stage && query.stage !== 'all' ? query.stage : '',
      department: query.department ?? '',
      sort: query.sort && query.sort !== 'recent' ? query.sort : '',
      from,
      to,
    })}`;
    return sendPublicJson(request, reply, key, (db) => queryPublicCasesSql(db, query));
  });
  app.get(
    '/api/public/transactions',
    {
      config: {
        rateLimit: {
          max: (req: FastifyRequest) =>
            ['csv', 'xlsx', 'pdf'].includes(
              (req.query as { format?: string } | undefined)?.format ?? '',
            )
              ? 8
              : 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const query = browserInput(transactionsQueryShape, request.query);
      const { from, to } = normalizeDateRange(query.from, query.to);
      const normalizedCategory =
        query.category === 'reservas'
          ? 'aportes'
          : query.category && query.category !== 'all'
            ? query.category
            : '';
      if (query.format) {
        const format = query.format;
        const exportLimit = format === 'pdf' ? PUBLIC_PDF_MOVEMENTS_LIMIT : PUBLIC_EXPORT_LIMIT;
        const exportedAt = new Date();
        const deptName = query.department
          ? (administrativeList('departments').items as Array<{ code: string; name: string }>).find(
              (item) => item.code === query.department,
            )?.name
          : undefined;
        const exportFilters = {
          category: normalizedCategory || undefined,
          department: query.department || undefined,
          departmentName: deptName,
          q: query.q || undefined,
          sort: query.sort ?? 'recent',
          from: from || undefined,
          to: to || undefined,
        };
        const filename = publicMovementsExportFilename(exportFilters, format, exportedAt);
        const stamp = await readPublicStamp(pool);
        const exportKey = `pub-tx:${stamp.revision}:${stamp.installation}:${format}:${JSON.stringify(exportFilters)}`;
        const { body } = await exportLimiter.run<Buffer | string>(exportKey, async () => {
          const { csvRows, csvTruncated } = await readOnly(pool, (db) =>
            queryPublicTransactionsSql(db, { ...query, exportLimit }),
          );
          if (csvTruncated) {
            fail(
              422,
              format === 'pdf'
                ? 'El PDF admite hasta 1.000 filas. Acota las fechas o los filtros, o descarga Excel/CSV (hasta 5.000 filas).'
                : 'El resultado supera las 5.000 filas. Acota las fechas o los filtros antes de descargar.',
            );
          }
          if (format === 'csv') return publicTransactionsToCsv(csvRows);
          if (format === 'xlsx') {
            return buildPublicMovementsExcel(csvRows, {
              origin,
              filters: exportFilters,
              exportedAt,
            });
          }
          return buildPublicMovementsPdf(csvRows, {
            origin,
            filters: exportFilters,
            exportedAt,
          });
        });
        const contentType =
          format === 'csv'
            ? 'text/csv; charset=utf-8'
            : format === 'xlsx'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : 'application/pdf';
        return reply
          .type(contentType)
          .header('Content-Disposition', `attachment; filename="${filename}"`)
          .send(body);
      }
      const key = `tx:${JSON.stringify({
        page: query.page,
        pageSize: query.pageSize ?? 20,
        q: (query.q ?? '').toLowerCase(),
        category: normalizedCategory,
        department: query.department ?? '',
        sort: query.sort && query.sort !== 'recent' ? query.sort : '',
        from,
        to,
      })}`;
      return sendPublicJson(request, reply, key, async (db) => {
        const {
          csvRows: _csvRows,
          csvTruncated: _csvTruncated,
          ...payload
        } = await queryPublicTransactionsSql(db, query);
        return payload;
      });
    },
  );
  app.get('/api/public/track/:code/export', rate(8), async (request, reply) => {
    const { code } = browserInput(c.publicCode, request.params);
    const query = browserInput(trackExportQuery, request.query);
    const normalizedCode = code.toUpperCase();
    const limit = query.format === 'pdf' ? PUBLIC_PDF_TRACK_LOG_LIMIT : PUBLIC_EXPORT_LIMIT;
    const exportedAt = new Date();
    const stamp = await readPublicStamp(pool);
    const exportKey = `pub-track:${stamp.revision}:${stamp.installation}:${normalizedCode}:${query.format}:${query.sort}`;
    let canonicalCode = normalizedCode;
    const { body: buffer } = await exportLimiter.run<Buffer>(exportKey, async () => {
      const bundle = await readOnly(pool, async (db) => {
        const tracking = await queryPublicTrackingSql(db, normalizedCode);
        if (!tracking) return null;
        const movements = await queryPublicMovementsExportSql(db, tracking.code, {
          dispatch: tracking.focusedDispatchCode ?? undefined,
          sort: query.sort,
          limit,
        });
        return { tracking, movements: movements ?? { items: [], total: 0, truncated: false } };
      });
      if (!bundle) fail(404, 'No encontramos una solicitud o entrega con ese código.');
      if (query.format === 'xlsx' && bundle.movements.truncated) {
        fail(
          422,
          'El historial de este caso supera las 5.000 filas para Excel. Consulta la bitácora en línea o descarga el reporte en PDF.',
        );
      }
      canonicalCode = bundle.tracking.focusedDispatchCode ?? bundle.tracking.code;
      return query.format === 'xlsx'
        ? buildPublicTrackExcel(bundle.tracking, bundle.movements, {
            origin,
            sort: query.sort,
            exportedAt,
          })
        : buildPublicTrackPdf(bundle.tracking, bundle.movements, {
            origin,
            sort: query.sort,
            exportedAt,
          });
    });
    const filename = publicTrackExportFilename(canonicalCode, query.format, exportedAt);
    return reply
      .type(
        query.format === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf',
      )
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(buffer);
  });
  app.get('/api/public/track/:code/movements', rate(60), (request, reply) => {
    const { code } = browserInput(c.publicCode, request.params);
    const query = browserInput(movementQuery, request.query);
    const requestCode = code.toUpperCase();
    if (!requestCode.startsWith('ALV-')) fail(422, 'Indica el código de la solicitud.');
    return sendPublicJson(
      request,
      reply,
      `movements:${requestCode}:${JSON.stringify({
        page: query.page,
        pageSize: query.pageSize ?? 10,
        sort: query.sort ?? 'recent',
        dispatch: query.dispatch ?? '',
      })}`,
      (db) => queryPublicMovementsSql(db, requestCode, query),
      'No encontramos la solicitud o el envío indicado.',
    );
  });
  app.get('/api/public/track/:code', rate(30), async (request, reply) => {
    const { code } = browserInput(c.publicCode, request.params);
    const normalizedCode = code.toUpperCase();
    return sendPublicJson(
      request,
      reply,
      `track:${normalizedCode}`,
      (db) => queryPublicTrackingSql(db, normalizedCode),
      'No encontramos una solicitud o entrega con ese código.',
    );
  });

  app.get('/api/territory/search', rate(120), (request, reply) => {
    const { q, department } = browserInput(
      z.object({
        q: z.string().trim().max(120).optional(),
        department: c.departmentCode.optional(),
      }),
      request.query,
    );
    return sendStaticJson(
      request,
      reply,
      searchPeruTerritory(q ?? '', department),
      TERRITORY_CACHE_CONTROL,
    );
  });
  app.get('/api/territory/locate', rate(120), (request, reply) => {
    const { lat, lng } = browserInput(pointSchema, request.query);
    return sendStaticJson(request, reply, locatePeruPoint(lat, lng), 'no-store');
  });
  app.post('/api/territory/locate', rate(120), async (request) => {
    const { lat, lng } = browserInput(pointSchema, request.body);
    return locatePeruPoint(lat, lng);
  });
  app.get('/api/territory/:level', rate(90), (request, reply) => {
    const { level } = browserInput(
      z.object({ level: z.enum(['departments', 'provinces', 'districts']) }),
      request.params,
    );
    const { parent } = browserInput(
      z.object({
        parent: z
          .string()
          .regex(/^(?:0[1-9]|1[0-9]|2[0-5])(?:\d\d)?$/)
          .optional(),
      }),
      request.query,
    );
    return sendStaticJson(
      request,
      reply,
      administrativeList(level, parent),
      TERRITORY_CACHE_CONTROL,
    );
  });
  app.get('/api/territory/district/:code', rate(90), (request, reply) => {
    const { code } = browserInput(
      z.object({ code: z.string().regex(/^(?:0[1-9]|1[0-9]|2[0-5])\d{4}$/) }),
      request.params,
    );
    return sendStaticJson(request, reply, districtGeometry(code), TERRITORY_CACHE_CONTROL);
  });

  app.post(
    '/api/login',
    rate(8, '15 minutes', (req) => {
      const user =
        typeof (req.body as { username?: unknown } | undefined)?.username === 'string'
          ? (req.body as { username: string }).username.trim().toLowerCase()
          : '';
      return `web-login:${req.ip}:${user}`;
    }),
    async (request, reply) => {
      const body = browserInput(c.login, request.body);
      const decision = loginGuard.check(request.ip, body.username);
      if (!decision.allowed) {
        request.log.warn(
          {
            event: 'login_throttled',
            scope: decision.scope,
            accountHash: hashIdentifier(body.username),
            retryAfterSec: decision.retryAfterSec,
          },
          'Acceso limitado temporalmente',
        );
        reply.header('Retry-After', String(decision.retryAfterSec));
        fail(
          429,
          'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.',
        );
      }
      try {
        const session = await identity.authenticate(pool, body, token(request));
        loginGuard.recordSuccess(request.ip, body.username);
        reply.setCookie(identity.sessionCookie, session.token, cookie);
        return { user: browserUser(session.actor) };
      } catch (error) {
        if (error instanceof ApiError && error.statusCode === 401) {
          const recorded = loginGuard.recordFailure(request.ip, body.username);
          request.log.warn(
            {
              event: 'login_failed',
              accountHash: hashIdentifier(body.username),
              accountFailures: recorded.accountFailures,
              ipFailures: recorded.ipFailures,
              retryAfterSec: recorded.retryAfterSec,
            },
            'Intento de acceso rechazado',
          );
        }
        throw error;
      }
    },
  );
  app.post('/api/register', rate(10), async (request, reply) => {
    const { accessType, extraAccessTypes, ...body } = browserInput(
      c.register.omit({ role: true }).extend({
        accessType: z.union([c.role, z.literal('ADMIN')]),
        extraAccessTypes: z.array(c.role).max(2).default([]),
      }),
      request.body,
    );
    if (accessType === 'ADMIN') {
      if (!body.invitationToken)
        fail(403, 'El acceso de gestor administrativo requiere una invitación vigente.');
      const parsedPassword = c.adminPassword.safeParse(body.password);
      if (!parsedPassword.success)
        fail(422, 'La contraseña de gestor requiere al menos 12 caracteres y no ser predecible.');
      const password = parsedPassword.data;
      const credentials = await identity.hashPassword(password);
      const session = await transaction(pool, (db) =>
        identity.registerAdminOperator(
          db,
          {
            name: body.name,
            username: body.username,
            password,
            invitationToken: body.invitationToken!,
          },
          credentials,
        ),
      );
      invalidatePublic();
      reply.setCookie(identity.sessionCookie, session.token, cookie);
      return { user: browserUser(session.actor) };
    }
    const credentials = await identity.hashPassword(body.password);
    const session = await transaction(pool, async (db) => {
      const result = await identity.signUp(db, { ...body, role: accessType }, credentials);
      for (const role of new Set(extraAccessTypes.filter((role) => role !== accessType)))
        await identity.addBrowserAccess(db, result.actor, role, body.username);
      return result;
    });
    invalidatePublic();
    reply.setCookie(identity.sessionCookie, session.token, cookie);
    return { user: browserUser(session.actor) };
  });
  app.post('/api/setup', rate(8), async (request, reply) => {
    const input = browserInput(
      z.strictObject({
        token: z.string().max(128),
        password: c.adminPassword,
        name: z.string().trim().min(1).max(180),
      }),
      request.body,
    );
    const hash = (value: string) => createHash('sha256').update(value).digest();
    if (
      !setupToken ||
      setupToken.length < 32 ||
      !timingSafeEqual(hash(input.token), hash(setupToken))
    )
      fail(403, 'La configuración inicial requiere el código de esta instalación.');
    const username = browserInput(
      c.username,
      options.adminUsername ?? process.env.ALIVIA_ADMIN_USERNAME ?? 'superadmin',
    );
    const credentials = await identity.hashPassword(input.password);
    await transaction(pool, (db) =>
      identity.bootstrapAdministrator(
        db,
        { username, name: input.name, password: input.password },
        credentials,
      ),
    );
    const session = await identity.authenticate(pool, { username, password: input.password });
    invalidatePublic();
    reply.setCookie(identity.sessionCookie, session.token, cookie);
    return { user: browserUser(session.actor) };
  });
  app.post('/api/invitations/preview', rate(20), async (request) => {
    const { token } = browserInput(c.tokenBody, request.body);
    const value = await identity.browserInvitation(pool, token);
    if (value.adminLevel === 'OPERATOR') {
      return {
        kind: 'ADMIN_OPERATOR',
        accessType: 'ADMIN',
        adminLevel: 'OPERATOR',
        username: value.username,
        targetUserId: value.targetUserId,
        communeName: null,
        expiresAt: value.expiresAt,
      };
    }
    let orgName: string | undefined;
    if (value.organizationId) {
      const { rows } = await pool.query<{ name: string }>(
        'SELECT name FROM org.organizations WHERE id=$1',
        [value.organizationId],
      );
      orgName = rows[0]?.name;
    }
    const kind =
      value.role === 'COM'
        ? value.succession
          ? 'REPRESENTATIVE'
          : value.organizationId
            ? 'MEMBER'
            : 'COMMUNITY'
        : value.role === 'ONG'
          ? value.organizationId
            ? 'NGO_MEMBER'
            : 'NGO'
          : value.succession
            ? 'BRIGADE_RESPONSIBLE'
            : value.organizationId
              ? 'BRIGADE_MEMBER'
              : 'BRIGADE';
    return {
      kind,
      accessType: value.role,
      username: value.username,
      targetUserId: value.targetUserId,
      ...(orgName && value.role === 'COM' ? { communeName: orgName } : {}),
      ...(orgName && value.role === 'ONG' ? { ngoName: orgName } : {}),
      ...(orgName && value.role === 'BRI' ? { brigadeName: orgName } : {}),
      expiresAt: value.expiresAt,
    };
  });
  app.get('/api/session', async (request) => ({
    user: browserUser(await useActor(request)),
  }));
  app.post('/api/logout', async (request, reply) => {
    if (token(request)) await transaction(pool, (db) => identity.logOut(db, token(request)!));
    reply.clearCookie(identity.sessionCookie, cookie);
    return { ok: true };
  });
  app.post('/api/sessions/revoke', async (request, reply) => {
    const result = await transaction(pool, async (db) => {
      await identity.revokeSessions(db, await identity.readSession(db, token(request), true));
      return { message: 'Sesiones revocadas.' };
    });
    reply.clearCookie(identity.sessionCookie, cookie);
    return result;
  });
  app.post(
    '/api/account/password',
    rate(
      8,
      '15 minutes',
      (req) => `web-password:${req.ip}:${hashIdentifier(token(req) ?? 'anon')}`,
    ),
    async (request, reply) => {
      const body = browserInput(c.changePassword, request.body);
      const changed = await identity.changeOwnPassword(pool, token(request), body);
      loginGuard.recordSuccess(request.ip, changed.actor.username);
      reply.setCookie(identity.sessionCookie, changed.token, cookie);
      return {
        ok: true,
        revokedOtherSessions: changed.revokedOtherSessions,
        message:
          changed.revokedOtherSessions > 0
            ? changed.revokedOtherSessions === 1
              ? 'Contraseña actualizada. Se cerró 1 sesión en otro dispositivo.'
              : `Contraseña actualizada. Se cerraron ${changed.revokedOtherSessions} sesiones en otros dispositivos.`
            : 'Contraseña actualizada. Tu sesión sigue activa en este dispositivo.',
      };
    },
  );
  app.get('/api/notifications/summary', rate(120), async (request, reply) => {
    const actor = await useActor(request);
    reply.header('Cache-Control', 'no-store');
    return readOnly(pool, (db) => notifications.getNotificationSummary(db, actor));
  });
  app.get('/api/notifications', rate(60), async (request, reply) => {
    const actor = await useActor(request);
    const { limit } = browserInput(
      z.object({ limit: z.coerce.number().int().min(1).max(50).optional().default(25) }),
      request.query,
    );
    reply.header('Cache-Control', 'no-store');
    return readOnly(pool, (db) => notifications.listNotifications(db, actor, limit));
  });
  app.post('/api/notifications/:id/read', rate(120), async (request) => {
    const actor = await useActor(request);
    const { id } = browserInput(z.object({ id: c.uuid }), request.params);
    return notifications.markNotificationRead(pool, actor, id);
  });
  app.post('/api/notifications/read-all', rate(60), async (request) => {
    const actor = await useActor(request);
    return notifications.markAllNotificationsRead(pool, actor);
  });
  app.get('/api/account/notification-preferences', rate(60), async (request, reply) => {
    const actor = await useActor(request);
    reply.header('Cache-Control', 'no-store');
    return readOnly(pool, (db) => notifications.getNotificationPreferences(db, actor));
  });
  app.post('/api/account/notification-preferences', rate(30), async (request) => {
    const actor = await useActor(request);
    const body = browserInput(notifications.updateNotificationPreferencesSchema, request.body);
    const preferences = await notifications.saveNotificationPreferences(pool, actor, body);
    return {
      ok: true,
      preferences,
      message: 'Preferencias de notificaciones guardadas.',
    };
  });
  app.get('/api/workspace', async (request, reply) => {
    const { screen } = browserInput(
      z.object({ screen: z.string().max(1200).optional() }),
      request.query,
    );
    const day = new Date().toISOString().slice(0, 10);
    const ifNoneMatch = request.headers['if-none-match'];
    if (ifNoneMatch) {
      const [actor, stamp] = await Promise.all([useActor(request), readWorkspaceStamp(pool)]);
      const user = browserUser(actor);
      const path = workspaceLocation(screen, user);
      const fastEtag = workspaceEtag(stamp, day, path, user, actor.contexts);
      if (ifNoneMatch === fastEtag) {
        reply.header('ETag', fastEtag);
        return reply.code(304).send();
      }
    }
    const { payload, etag } = await readOnly(pool, async (db) => {
      const actor = await identity.readSession(db, token(request));
      const user = browserUser(actor);
      const path = workspaceLocation(screen, user);
      const stamp = await readWorkspaceStamp(db);
      const data = await scope(db, actor, path);
      return {
        payload: {
          ...projectWorkspace(data, user, path, stamp.revision),
          map,
          demoMode: false,
          simulatedOperations: false,
        },
        etag: workspaceEtag(stamp, day, path, user, actor.contexts),
      };
    });
    reply.header('ETag', etag);
    if (ifNoneMatch === etag) return reply.code(304).send();
    return payload;
  });
  app.post('/api/action', { ...rate(120), bodyLimit: 2_100_000 }, async (request) => {
    const { type, payload } = browserInput(commandSchema, request.body);
    const key = browserInput(c.idempotencyKey, request.headers['x-request-id']);
    let preconfirmedEvidenceIds: string[] | undefined;
    if (type === 'RECEIVE' && payload.evidence !== undefined && payload.evidence !== null) {
      const previewActor = await useActor(request);
      preconfirmedEvidenceIds = await prepareActionEvidence(
        pool,
        previewActor,
        payload,
        key,
        storage,
      );
    }
    let committedActor: Actor | undefined;
    let newlyExecuted = false;
    const saved = await transaction(pool, async (db) => {
      const currentToken = token(request);
      const actor = await identity.readSession(db, currentToken, true);
      committedActor = actor;
      const installation = await browserInstallation(db);
      if (request.headers['x-operation'] && request.headers['x-operation'] !== installation)
        fail(409, 'La instalación cambió. Vuelve a abrir el formulario.');
      const selected = request.headers['x-workspace'];
      if (selected && selected !== workspace(actor)) fail(409, 'El espacio de trabajo cambió.');
      return idempotent(
        db,
        actor,
        key,
        { transport: 'web', type, payload, workspace: workspace(actor) },
        () => {
          newlyExecuted = true;
          return browserCommand(
            db,
            actor,
            currentToken!,
            type,
            payload,
            secret,
            storage,
            preconfirmedEvidenceIds,
          );
        },
      );
    });
    invalidatePublic();
    if (committedActor && newlyExecuted) {
      try {
        await notifications.dispatchActionNotifications(
          pool,
          committedActor,
          type,
          payload as Record<string, unknown>,
          saved as Record<string, unknown>,
        );
      } catch (err) {
        request.log.warn({ err, type }, 'Fallo no bloqueante al generar notificaciones');
      }
    }
    if (
      committedActor &&
      isInvitationCommand(type) &&
      typeof (saved as { id?: unknown }).id === 'string'
    ) {
      const link = await identity
        .reopenInvitation(pool, committedActor, (saved as { id: string }).id, secret)
        .catch(() => null);
      if (link) return { ...saved, invitationToken: link.token };
    }
    return saved;
  });
  app.get('/api/commands/:key', async (request) => {
    const actor = await useActor(request);
    const { key } = browserInput(z.object({ key: c.idempotencyKey }), request.params);
    return required(
      pool,
      'SELECT response AS result,created_at AS "committedAt" FROM audit.idempotency WHERE key=$1 AND actor_id=$2 AND response IS NOT NULL',
      [key, actor.id],
      'Envío no encontrado para esta cuenta.',
    );
  });
  app.get('/api/admin/activity', rate(60), async (request) => {
    const actor = await useActor(request);
    requireRootAdmin(actor);
    const query = browserInput(
      z.object({
        scope: z.enum(['access', 'operation']).default('access'),
        actorId: z.preprocess((v) => (v === '' ? undefined : v), c.uuid.optional()),
        category: z.string().trim().max(30).optional(),
        page: c.pagination.shape.page,
        pageSize: z.coerce.number().int().min(1).max(50).default(20),
      }),
      request.query,
    );
    return readOnly(pool, (db) => queryAdminActivity(db, query));
  });
  app.get('/api/admin/activity/export', rate(20), async (request, reply) => {
    const actor = await useActor(request);
    requireRootAdmin(actor);
    const query = browserInput(
      z.object({
        format: z.enum(['pdf', 'xlsx']),
        scope: z.enum(['access', 'operation']).default('access'),
        actorId: z.preprocess((v) => (v === '' ? undefined : v), c.uuid.optional()),
        category: z.string().trim().max(30).optional(),
      }),
      request.query,
    );
    const exportedAt = new Date();
    const exportedBy = `${actor.name} (@${actor.username})`;
    const { body: file } = await exportLimiter.run<Buffer>(null, async () => {
      const data = await readOnly(pool, (db) =>
        queryAdminActivity(db, {
          scope: query.scope,
          actorId: query.actorId,
          category: query.category,
          page: 1,
          pageSize: ACTIVITY_EXPORT_LIMIT,
        }),
      );
      return query.format === 'xlsx'
        ? buildAdminActivityExcel(data, {
            actorId: query.actorId,
            category: query.category,
            exportedBy,
            exportedAt,
          })
        : buildAdminActivityPdf(data, {
            actorId: query.actorId,
            category: query.category,
            exportedBy,
            exportedAt,
          });
    });
    const filename = activityExportFilename(query.scope, query.format, exportedAt);
    return reply
      .type(
        query.format === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf',
      )
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'no-store')
      .send(file);
  });
  app.get('/api/diagnostics', async (request) => {
    requireRootAdmin(await useActor(request));
    const database = await required(
      pool,
      "SELECT current_setting('server_version') AS version,true AS ok",
      [],
    );
    const { rows: migrations } = await pool.query(
      'SELECT name,applied_at FROM public.alivia_migrations ORDER BY name',
    );
    return {
      database,
      maintenance: { ok: true },
      migrations,
      evidenceStorageConfigured: Boolean(storage),
    };
  });

  async function authorizedDispatch(request: FastifyRequest, id: string) {
    const actor = await useActor(request);
    const record = await required<{
      id: string;
      version: number;
      state: string;
      withdrawn_at: Date | null;
      origin: [number, number];
      destination: [number, number];
    }>(
      pool,
      `SELECT d.id,d.version,d.state,d.withdrawn_at,
      ARRAY[a.origin_latitude,a.origin_longitude] AS origin,
      ARRAY[r.destination_latitude,r.destination_longitude] AS destination
      FROM logistics.dispatches d JOIN logistics.assignments a ON a.id=d.assignment_id
      JOIN logistics.requests r ON r.id=a.request_id WHERE d.id=$1 AND
        ($2='COM' AND r.community_id=$3 OR $2='ONG' AND a.ngo_id=$3 OR $2='BRI' AND
          (d.brigade_id=$3 OR EXISTS (SELECT FROM logistics.handoffs h
             WHERE h.dispatch_id=d.id AND h.to_brigade=$3 AND h.accepted_by IS NULL)))`,
      [id, actor.role, actor.organizationId],
      'Traslado no disponible para esta cuenta.',
    );
    return { actor, record };
  }
  app.get('/api/geography/route', rate(60), async (request) => {
    const { dispatchId, at } = browserInput(
      z.object({
        dispatchId: c.uuid,
        at: z.literal('withdrawal').optional(),
      }),
      request.query,
    );
    const { actor } = await authorizedDispatch(request, dispatchId);
    if (at) fail(404, 'Retiro sin recorrido archivado.');
    return readOnly(pool, async (db) => {
      const dispatchUrl =
        actor.role === 'ONG' || actor.role === 'BRI'
          ? new URL(
              `/${actor.role === 'ONG' ? 'ong' : 'brigada'}/despachos/${dispatchId}`,
              'http://workspace.local',
            )
          : undefined;
      const data = await scope(db, actor, dispatchUrl);
      const item = data.dispatches.find((row: { id: string }) => row.id === dispatchId);
      if (!item) fail(404, 'Traslado no disponible.');
      return suggestedRoute(data, item);
    });
  });
  app.post('/api/geography/route', rate(12), async (request) => {
    const input = browserInput(
      z.strictObject({
        dispatchId: c.uuid,
        leg: z.enum(['pickup', 'delivery']),
        origin: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
      }),
      request.body,
    );
    const { record, actor } = await authorizedDispatch(request, input.dispatchId);
    need(actor, 'BRI', 'transfers');
    const owned = await required<{ id: string }>(
      pool,
      'SELECT id FROM logistics.dispatches WHERE id=$1 AND brigade_id=$2',
      [record.id, actor.organizationId],
    );
    if (!map.routingEnabled) fail(503, 'El cálculo vial no está configurado.');
    if (
      (input.leg === 'pickup' && (!input.origin || record.withdrawn_at)) ||
      (input.leg === 'delivery' && input.origin)
    )
      fail(409, 'Indica un origen válido para la etapa del recorrido.');
    const route = await calculateRoadRoute(
      input.origin ?? record.origin,
      input.leg === 'pickup' ? record.origin : record.destination,
    ).catch(() => fail(503, 'El servicio vial no está disponible.'));
    const latest = await authorizedDispatch(request, owned.id);
    if (latest.record.version !== record.version)
      fail(409, 'El traslado cambió durante la consulta.');
    return route;
  });
  app.get('/api/receipts/:id/:file', rate(30), async (request, reply) => {
    const { id, file } = browserInput(
      z.object({ id: c.uuid, file: z.enum(['acta.pdf', 'manifest.xlsx', 'evidence']) }),
      request.params,
    );
    const { actor } = await authorizedDispatch(request, id);
    if (file === 'evidence') {
      if (actor.role === 'COM') need(actor, 'COM', 'receipts');
      else if (actor.role !== 'ONG' && actor.role !== 'BRI')
        fail(403, 'Esta cuenta no puede consultar evidencias de esta entrega.');
      const evidence = await required<{ id: string }>(
        pool,
        'SELECT id FROM logistics.evidence_files WHERE dispatch_id=$1 AND receipt_id IS NOT NULL ORDER BY created_at,id LIMIT 1',
        [id],
        'Evidencia no disponible.',
      );
      return reply.redirect((await signedDownload(pool, actor, evidence.id, storage)).url);
    }
    need(actor, 'COM', 'receipts');
    const receipt = await required<{ id: string }>(
      pool,
      'SELECT id FROM logistics.receipts WHERE dispatch_id=$1 AND final',
      [id],
      'Documento no disponible.',
    );
    const excel = file === 'manifest.xlsx';
    let documentCode = receipt.id;
    const { body: fileBuffer } = await exportLimiter.run<Buffer>(null, async () => {
      const document = await receiptDocument(pool, actor, receipt.id, excel);
      documentCode = document.code;
      return document.file;
    });
    return reply
      .type(
        excel
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf',
      )
      .header('Content-Disposition', `attachment; filename="${documentCode}-${file}"`)
      .send(fileBuffer);
  });
}
