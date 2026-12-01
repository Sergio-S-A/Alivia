import { z } from 'zod';
import { username as usernameSchema } from '@alivia/contracts/api';
import type { ObjectStoreConfig } from './storage.ts';

export const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ });

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const booleanFlag = (defaultValue: boolean) =>
  z.preprocess((value) => {
    const normalized = emptyToUndefined(value);
    if (normalized === undefined) return defaultValue;
    if (normalized === 'true' || normalized === '1' || normalized === true) return true;
    if (normalized === 'false' || normalized === '0' || normalized === false) return false;
    return normalized;
  }, z.boolean());

export type TrustProxySetting =
  boolean | string | string[] | ((address: string, hop: number) => boolean);

const trustProxySchema = z.preprocess(
  (value) => {
    const normalized = emptyToUndefined(value);
    if (normalized === undefined) return false;
    if (typeof normalized === 'boolean') return normalized;
    if (typeof normalized === 'number' && Number.isInteger(normalized) && normalized >= 0) {
      return normalized === 0 ? false : (_address: string, hop: number) => hop <= normalized;
    }
    if (typeof normalized === 'string') {
      const trimmed = normalized.trim();
      if (trimmed === 'true') return true;
      if (trimmed === 'false') return false;
      if (/^\d+$/.test(trimmed)) {
        const hops = Number(trimmed);
        return hops === 0 ? false : (_address: string, hop: number) => hop <= hops;
      }
      return trimmed;
    }
    return normalized;
  },
  z.custom<TrustProxySetting>(
    (value) =>
      typeof value === 'boolean' ||
      (typeof value === 'string' && value.length > 0) ||
      typeof value === 'function' ||
      (Array.isArray(value) && value.every((item) => typeof item === 'string')),
  ),
);

function buildEnvSchema(defaultDocsEnabled: boolean) {
  return z
    .object({
      ALIVIA_DATABASE_URL: databaseUrl,
      ALIVIA_INVITATION_SECRET: z.string().min(32),
      ALIVIA_API_PORT: z.preprocess(
        emptyToUndefined,
        z.coerce.number().int().min(1).max(65535).optional(),
      ),
      PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).optional()),
      ALIVIA_API_HOST: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
      HOST: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
      ALIVIA_API_ORIGIN: z.preprocess(emptyToUndefined, z.url().optional()),
      ALIVIA_PUBLIC_ORIGIN: z.preprocess(emptyToUndefined, z.url().optional()),
      ALIVIA_SERVE_WEB: booleanFlag(false),
      ALIVIA_AUTO_MIGRATE: booleanFlag(false),
      ALIVIA_SETUP_TOKEN: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
      ALIVIA_ADMIN_USERNAME: z.preprocess(emptyToUndefined, usernameSchema.optional()),
      ALIVIA_DOCS_ENABLED: booleanFlag(defaultDocsEnabled),
      ALIVIA_TRUST_PROXY: trustProxySchema,
      ALIVIA_DB_POOL_MAX: z.preprocess(
        emptyToUndefined,
        z.coerce.number().int().min(2).max(100).default(12),
      ),
      ALIVIA_LOCAL_REVIEW: booleanFlag(false),
      ALIVIA_R2_ENDPOINT: z.preprocess(emptyToUndefined, z.url().optional()),
      ALIVIA_R2_BUCKET: z.preprocess(emptyToUndefined, z.string().min(3).optional()),
      ALIVIA_R2_ACCESS_KEY_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
      ALIVIA_R2_SECRET_ACCESS_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    })
    .superRefine((value, ctx) => {
      const configured = [
        value.ALIVIA_R2_ENDPOINT,
        value.ALIVIA_R2_BUCKET,
        value.ALIVIA_R2_ACCESS_KEY_ID,
        value.ALIVIA_R2_SECRET_ACCESS_KEY,
      ];
      if (configured.some(Boolean) && !configured.every(Boolean))
        ctx.addIssue({ code: 'custom', message: 'Completa la configuración R2.' });
      if (value.ALIVIA_R2_ENDPOINT) {
        const url = new URL(value.ALIVIA_R2_ENDPOINT);
        if (
          url.protocol !== 'https:' &&
          !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
        )
          ctx.addIssue({
            code: 'custom',
            path: ['ALIVIA_R2_ENDPOINT'],
            message: 'Usa HTTPS para el almacenamiento remoto.',
          });
      }
    });
}

export function config(env: NodeJS.ProcessEnv) {
  const parsed = buildEnvSchema(env.NODE_ENV !== 'production').safeParse(env);
  if (!parsed.success)
    throw new Error(
      'Configuración inválida: ' +
        parsed.error.issues.map((i) => i.path.join('.') || i.message).join(', '),
    );
  const value = parsed.data;
  const host = value.ALIVIA_API_HOST ?? value.HOST ?? '127.0.0.1';
  const port = value.ALIVIA_API_PORT ?? value.PORT ?? 4191;
  const configuredOrigin = value.ALIVIA_API_ORIGIN ?? value.ALIVIA_PUBLIC_ORIGIN;
  const origin = new URL(configuredOrigin ?? `http://127.0.0.1:${port}`);
  if (
    origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  )
    throw new Error('El origen público de la API requiere HTTPS.');
  const storage: ObjectStoreConfig | undefined =
    value.ALIVIA_R2_ENDPOINT &&
    value.ALIVIA_R2_BUCKET &&
    value.ALIVIA_R2_ACCESS_KEY_ID &&
    value.ALIVIA_R2_SECRET_ACCESS_KEY
      ? {
          endpoint: value.ALIVIA_R2_ENDPOINT,
          bucket: value.ALIVIA_R2_BUCKET,
          accessKeyId: value.ALIVIA_R2_ACCESS_KEY_ID,
          secretAccessKey: value.ALIVIA_R2_SECRET_ACCESS_KEY,
        }
      : undefined;
  const localReview =
    value.ALIVIA_LOCAL_REVIEW && ['127.0.0.1', 'localhost', '[::1]'].includes(host);
  return {
    database: value.ALIVIA_DATABASE_URL,
    invitationSecret: value.ALIVIA_INVITATION_SECRET,
    host,
    port,
    origin: origin.origin,
    storage,
    serveWeb: value.ALIVIA_SERVE_WEB,
    autoMigrate: value.ALIVIA_AUTO_MIGRATE,
    setupToken: value.ALIVIA_SETUP_TOKEN,
    adminUsername: value.ALIVIA_ADMIN_USERNAME,
    docsEnabled: value.ALIVIA_DOCS_ENABLED,
    trustProxy: value.ALIVIA_TRUST_PROXY,
    dbPoolMax: value.ALIVIA_DB_POOL_MAX,
    localReview,
    review: localReview,
  };
}
