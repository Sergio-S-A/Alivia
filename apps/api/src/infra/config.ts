import { z } from 'zod';
import type { ObjectStoreConfig } from './storage.ts';

export const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ });
const envSchema = z
  .object({
    ALIVIA_DATABASE_URL: databaseUrl,
    ALIVIA_INVITATION_SECRET: z.string().min(32),
    ALIVIA_API_PORT: z.coerce.number().int().min(1).max(65535).default(4191),
    ALIVIA_API_HOST: z.string().default('127.0.0.1'),
    ALIVIA_API_ORIGIN: z.url().optional(),
    ALIVIA_R2_ENDPOINT: z.url().optional(),
    ALIVIA_R2_BUCKET: z.string().min(3).optional(),
    ALIVIA_R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    ALIVIA_R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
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
export function config(env: NodeJS.ProcessEnv) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      'Configuración inválida: ' +
        parsed.error.issues.map((i) => i.path.join('.') || i.message).join(', '),
    );
  const value = parsed.data;
  const origin = new URL(value.ALIVIA_API_ORIGIN ?? `http://127.0.0.1:${value.ALIVIA_API_PORT}`);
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
  return {
    database: value.ALIVIA_DATABASE_URL,
    invitationSecret: value.ALIVIA_INVITATION_SECRET,
    host: value.ALIVIA_API_HOST,
    port: value.ALIVIA_API_PORT,
    origin: origin.origin,
    storage,
    review:
      env.ALIVIA_LOCAL_REVIEW === 'true' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(value.ALIVIA_API_HOST),
  };
}
