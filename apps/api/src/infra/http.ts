import type { FastifyInstance, FastifyReply, FastifyRequest, HTTPMethods } from 'fastify';
import { z } from 'zod';
import { errorBody, idempotencyKey } from '@alivia/contracts/api';
import { idempotent } from '../modules/audit/repository.ts';
import { readSession, sessionCookie } from '../modules/identity/repository.ts';
import type { Actor } from '../modules/identity/permissions.ts';
import { fail, transaction, type Pool, type PoolClient } from './database.ts';

type ObjectResult = object;
type Output<S> = S extends z.ZodType ? z.output<S> : undefined;
interface Definition<B, Q, P> {
  method: HTTPMethods;
  path: string;
  tags: string[];
  summary: string;
  body?: B;
  query?: Q;
  params?: P;
  response: z.ZodType;
  public?: boolean;
  status?: number;
  limit?: number;
  rateLimit?: {
    max: number;
    timeWindow: string;
    keyGenerator?: (req: FastifyRequest) => string;
  };
  binary?: string;
}
interface CoreContext<B, Q, P> {
  body: Output<B>;
  query: Output<Q>;
  params: Output<P>;
  req: FastifyRequest;
  reply: FastifyReply;
}
type TransactionContext<B, Q, P> = CoreContext<B, Q, P> & {
  db: PoolClient;
  actor: Actor;
  token: string;
};
const errors = {
  401: errorBody,
  403: errorBody,
  404: errorBody,
  409: errorBody,
  410: errorBody,
  422: errorBody,
  429: errorBody,
  503: errorBody,
};

export function http(app: FastifyInstance, pool: Pool, onWrite?: () => void) {
  function route<
    B extends z.ZodType | undefined,
    Q extends z.ZodType | undefined,
    P extends z.ZodType | undefined,
  >(
    definition: Definition<B, Q, P>,
    handler: (context: CoreContext<B, Q, P>) => Promise<unknown> | unknown,
    write = false,
  ) {
    app.route({
      method: definition.method,
      url: '/api/v2' + definition.path,
      ...(definition.rateLimit
        ? { config: { rateLimit: definition.rateLimit } }
        : definition.limit
          ? { config: { rateLimit: { max: definition.limit, timeWindow: '1 minute' } } }
          : {}),
      schema: {
        tags: definition.tags,
        summary: definition.summary,
        security: definition.public ? [] : [{ session: [] }],
        ...(definition.body ? { body: definition.body } : {}),
        ...(definition.query ? { querystring: definition.query } : {}),
        ...(definition.params ? { params: definition.params } : {}),
        ...(write
          ? {
              headers: z.object({
                'x-request-id': idempotencyKey,
                'x-workspace': z.string().optional(),
              }),
            }
          : {}),
        ...(definition.binary ? { produces: [definition.binary] } : {}),
        response: { ...errors, [definition.status ?? 200]: definition.response },
      },
      handler: async (req, reply) => {
        const result = await handler({
          body: req.body as Output<B>,
          query: req.query as Output<Q>,
          params: req.params as Output<P>,
          req,
          reply,
        });
        if (reply.sent) return;
        return reply.code(definition.status ?? 200).send(result);
      },
    });
  }

  function read<
    B extends z.ZodType | undefined,
    Q extends z.ZodType | undefined,
    P extends z.ZodType | undefined,
  >(
    def: Definition<B, Q, P>,
    handler: (context: CoreContext<B, Q, P> & { actor: Actor }) => Promise<unknown> | unknown,
  ) {
    route(def, async (ctx) =>
      handler({ ...ctx, actor: await readSession(pool, ctx.req.cookies[sessionCookie]) }),
    );
  }

  function write<
    B extends z.ZodType | undefined,
    Q extends z.ZodType | undefined,
    P extends z.ZodType | undefined,
  >(
    def: Definition<B, Q, P>,
    handler: (context: TransactionContext<B, Q, P>) => Promise<ObjectResult>,
    beforeTx?: (context: CoreContext<B, Q, P> & { actor: Actor }) => Promise<void>,
  ) {
    route(
      def,
      async (ctx) => {
        const token = ctx.req.cookies[sessionCookie];
        if (beforeTx) {
          const previewActor = await readSession(pool, token, false);
          await beforeTx({ ...ctx, actor: previewActor });
        }
        const saved = await transaction(pool, async (db) => {
          const actor = await readSession(db, token, true);
          const current = actor.organizationId
            ? `${actor.role}:${actor.organizationId}`
            : actor.role;
          const supplied = ctx.req.headers['x-workspace'];
          if (supplied && supplied !== current) fail(409, 'El espacio de trabajo cambió.');
          const input = {
            method: ctx.req.method,
            route: ctx.req.routeOptions.url,
            params: ctx.params,
            body: ctx.body,
          };
          return idempotent(db, actor, ctx.req.headers['x-request-id'] as string, input, () =>
            handler({ ...ctx, db, actor, token: token! }),
          );
        });
        onWrite?.();
        return saved;
      },
      true,
    );
  }
  return { route, read, write };
}
export type Http = ReturnType<typeof http>;
