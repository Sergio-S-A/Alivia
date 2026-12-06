import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import scalarApiReference from '@scalar/fastify-api-reference';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import * as c from '@alivia/contracts/api';
import { ApiError, fail, type Pool } from './infra/database.ts';
import type { TrustProxySetting } from './infra/config.ts';
import { http } from './infra/http.ts';
import { createPublicCache } from './infra/read-cache.ts';
import type { ObjectStorage } from './infra/storage.ts';
import { identityRoutes } from './modules/identity/routes.ts';
import { organizationRoutes } from './modules/organizations/routes.ts';
import { territoryRoutes } from './modules/territory/routes.ts';
import { requestRoutes } from './modules/requests/routes.ts';
import { inventoryRoutes } from './modules/inventory/routes.ts';
import { dispatchRoutes } from './modules/dispatch/routes.ts';
import { receiptRoutes } from './modules/receipts/routes.ts';
import { transparencyRoutes } from './modules/transparency/routes.ts';
import { requireAdmin } from './modules/identity/permissions.ts';
import { browserRoutes } from './browser/routes.ts';
import { browserAssets } from './browser/assets.ts';

interface Options {
  pool: Pool;
  origin: string;
  invitationSecret: string;
  storage?: ObjectStorage;
  log?: boolean;
  review?: boolean;
  webDirectory?: string;
  setupToken?: string;
  adminUsername?: string;
  docsEnabled?: boolean;
  trustProxy?: TrustProxySetting;
  publicCacheTtlMs?: number;
}
export async function buildApp(options: Options) {
  const { pool, storage, origin, invitationSecret } = options;
  const docsEnabled = options.docsEnabled ?? process.env.NODE_ENV !== 'production';
  const publicCache = createPublicCache({
    ttlMs: options.publicCacheTtlMs ?? (process.env.NODE_ENV === 'production' ? 5_000 : 0),
  });
  const isHttpsOrigin = new URL(origin).protocol === 'https:';
  const app = Fastify({
    trustProxy: options.trustProxy ?? false,
    logger: options.log
      ? {
          level: 'info',
          redact: ['req.headers.cookie', 'res.headers.set-cookie', 'req.headers.authorization'],
        }
      : false,
    bodyLimit: 128 * 1024,
    requestTimeout: 20000,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  await app.register(cookie);
  await app.register(compress, { global: true, threshold: 1024 });
  await app.register(rateLimit, {
    global: true,
    max: 240,
    timeWindow: '1 minute',
    hook: 'preHandler',
  });
  if (docsEnabled) {
    await app.register(swagger, {
      openapi: {
        info: {
          title: 'Alivía',
          description: 'Contratos de coordinación y trazabilidad humanitaria.',
          version: '2.0.0',
        },
        components: {
          securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'alivia_session' } },
        },
      },
      transform: jsonSchemaTransform,
    });
    await app.register(scalarApiReference, {
      routePrefix: '/docs',
      openApiDocumentEndpoints: { json: '/json', yaml: '/yaml' },
      configuration: { title: 'Alivía', persistAuth: false },
    });
  }

  app.addHook('onRequest', async (req, reply) => {
    reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    if (isHttpsOrigin || req.headers['x-forwarded-proto'] === 'https') {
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
    if (docsEnabled) {
      app.get('/', { schema: { hide: true } }, (_, reply) => reply.redirect('/docs'));
    }
  }
  browserRoutes(app, { ...options, publicCache });

  if (options.review) {
    const reviewFiles = [
      [
        '/revision/evidencias',
        new URL('../review/evidence.html', import.meta.url),
        'text/html; charset=utf-8',
      ],
      [
        '/revision/client.mjs',
        new URL('../review/client.mjs', import.meta.url),
        'text/javascript; charset=utf-8',
      ],
      [
        '/revision/evidence-browser.mjs',
        new URL(import.meta.resolve('@alivia/contracts/evidence-browser.mjs')),
        'text/javascript; charset=utf-8',
      ],
    ] as const;
    for (const [path, file, mime] of reviewFiles)
      app.get(path, { schema: { hide: true } }, async (_, reply) =>
        reply.type(mime).send(await readFile(file)),
      );
  }
  const api = http(app, pool, () => publicCache.invalidate());
  const tags = ['Administración'];
  api.route(
    {
      method: 'GET',
      path: '/health',
      tags,
      summary: 'Comprobar el estado de PostgreSQL y el esquema',
      response: z.object({ ok: z.boolean(), database: z.literal('PostgreSQL 16') }),
      public: true,
    },
    async () => {
      const { rows } = await pool.query('SELECT name FROM public.alivia_migrations LIMIT 1');
      if (!rows.length) fail(503, 'Aplica primero las migraciones.');
      return { ok: true, database: 'PostgreSQL 16' };
    },
  );
  api.read(
    {
      method: 'GET',
      path: '/diagnostics',
      tags,
      summary: 'Consultar dependencias y migraciones desde Administración',
      response: c.row,
    },
    async ({ actor }) => {
      requireAdmin(actor);
      const { rows } = await pool.query(
        'SELECT name,applied_at FROM public.alivia_migrations ORDER BY name',
      );
      return { ok: true, migrations: rows, evidenceStorageConfigured: Boolean(storage) };
    },
  );
  identityRoutes(api, pool, invitationSecret, new URL(origin).protocol === 'https:');
  organizationRoutes(api, pool);
  territoryRoutes(api, pool);
  requestRoutes(api, pool);
  inventoryRoutes(api, pool);
  dispatchRoutes(api, pool);
  receiptRoutes(api, pool, storage);
  transparencyRoutes(api, pool);
  return app;
}
