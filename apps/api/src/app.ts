import Fastify, { type FastifyRequest } from 'fastify';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { ApiError, fail, type Pool } from './infra/database.ts';
import type { TrustProxySetting } from './infra/config.ts';
import { createPublicCache } from './infra/read-cache.ts';
import {
  createExportLimiter,
  createLoginGuard,
  ExportBusyError,
  type ExportLimiter,
  type LoginGuard,
} from './infra/security.ts';
import type { ObjectStorage } from './infra/storage.ts';
import { browserRoutes } from './browser/routes.ts';
import { browserAssets } from './browser/assets.ts';

interface Options {
  pool: Pool;
  origin: string;
  invitationSecret: string;
  storage?: ObjectStorage;
  log?: boolean;
  webDirectory?: string;
  setupToken?: string;
  adminUsername?: string;
  trustProxy?: TrustProxySetting;
  publicCacheTtlMs?: number;
  loginGuard?: LoginGuard;
  exportLimiter?: ExportLimiter;
}

export async function buildApp(options: Options) {
  const { origin } = options;
  const publicCache = createPublicCache({
    ttlMs: options.publicCacheTtlMs ?? (process.env.NODE_ENV === 'production' ? 5_000 : 0),
  });
  const loginGuard = options.loginGuard ?? createLoginGuard();
  const exportLimiter =
    options.exportLimiter ??
    createExportLimiter({
      cacheTtlMs:
        options.publicCacheTtlMs !== undefined
          ? options.publicCacheTtlMs
          : process.env.NODE_ENV === 'production'
            ? 30_000
            : 0,
    });
  const isHttpsOrigin = new URL(origin).protocol === 'https:';
  const app = Fastify({
    trustProxy: options.trustProxy ?? false,
    logger: options.log
      ? {
          level: 'info',
          // Raw URLs can contain invitations, identifiers and search terms.
          serializers: {
            req: (request: FastifyRequest) => ({
              method: request.method,
              route: request.routeOptions?.url ?? 'unmatched',
            }),
          },
          redact: ['req.headers.cookie', 'res.headers.set-cookie', 'req.headers.authorization'],
        }
      : false,
    bodyLimit: 128 * 1024,
    requestTimeout: 20000,
  });
  await app.register(cookie);
  await app.register(compress, { global: true, threshold: 1024 });
  await app.register(rateLimit, {
    global: true,
    max: 240,
    timeWindow: '1 minute',
    hook: 'preHandler',
  });

  app.addHook('onRequest', async (req, reply) => {
    reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)')
      .header('Cross-Origin-Opener-Policy', 'same-origin')
      .header('Cross-Origin-Resource-Policy', 'same-origin');
    if (isHttpsOrigin || req.protocol === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store').header('X-Frame-Options', 'DENY');
    }
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      ((req.headers.origin && req.headers.origin !== origin) ||
        req.headers['sec-fetch-site'] === 'cross-site')
    )
      fail(403, 'El origen de la consulta no está autorizado.');
  });

  app.setErrorHandler((error, req, reply) => {
    const e = error as Error & {
      code?: string;
      statusCode?: number;
      status?: number;
      validation?: unknown;
      fields?: Record<string, string>;
    };
    let status = e.statusCode ?? e.status ?? 500;
    let message = e.message;
    const fields = e.fields;
    if (e.validation) {
      status = 422;
      message = 'Revisa el formato, los campos y las cantidades del formulario.';
    }
    if (e.code === '23505') {
      status = 409;
      message = 'Ya existe un registro con esos datos o la operación fue tomada.';
    }
    if (e.code === '23503' || e.code === '23514' || e.code === '22008') {
      status = 422;
      message = 'El registro no cumple las reglas de integridad o fecha.';
    }
    if (e.code === '55P03' || e.code === '40P01' || e.code === '40001') {
      status = 409;
      message = 'Otra operación está en curso. Reintenta el mismo envío.';
    }
    if (error instanceof ExportBusyError) {
      reply.header('Retry-After', String(error.retryAfterSec));
    }
    if (status >= 500) {
      req.log.error({ code: e.code, name: e.name }, 'Fallo de la operación');
      if (!(e instanceof ApiError)) message = 'El servicio no pudo completar la operación.';
    }
    void reply.status(status).send({
      error: message,
      code: `HTTP_${status}`,
      ...(status < 500 && fields && { fields }),
    });
  });

  if (options.webDirectory) app.setNotFoundHandler(browserAssets(options.webDirectory, origin));
  else {
    app.setNotFoundHandler((_, reply) =>
      reply.code(404).send({ error: 'Recurso no disponible.', code: 'HTTP_404' }),
    );
  }

  browserRoutes(app, { ...options, publicCache, loginGuard, exportLimiter });
  return app;
}
