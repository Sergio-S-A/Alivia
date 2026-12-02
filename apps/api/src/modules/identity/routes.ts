import { z } from 'zod';
import * as c from '@alivia/contracts/api';
import { transaction, readPage, type Pool } from '../../infra/database.ts';
import type { Http } from '../../infra/http.ts';
import {
  acceptInvitation,
  authenticate,
  changeAccount,
  changeContext,
  changePrimary,
  logOut,
  makeInvitation,
  previewInvite,
  readSession,
  registerAccount,
  reopenInvitation,
  revokeInvitation,
  revokeSessions,
  sessionCookie,
  sessionMaxAge,
} from './repository.ts';
import { isRootAdmin, requireRootAdmin } from './permissions.ts';

export function identityRoutes(http: Http, pool: Pool, secret: string, secure: boolean) {
  const tags = ['Identidad'];
  const cookie = {
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'strict' as const,
    maxAge: sessionMaxAge,
  };
  const loginReply = z.object({ user: c.session });
  const inviteReply = z.object({ id: c.uuid, token: c.invitationToken });
  http.route(
    {
      method: 'POST',
      path: '/auth/login',
      tags,
      summary: 'Iniciar sesión con usuario y contraseña',
      body: c.login,
      response: loginReply,
      public: true,
      rateLimit: {
        max: 8,
        timeWindow: '15 minutes',
        keyGenerator: (req) => {
          const user =
            typeof (req.body as { username?: unknown } | undefined)?.username === 'string'
              ? (req.body as { username: string }).username.trim().toLowerCase()
              : '';
          return `v2-login:${req.ip}:${user}`;
        },
      },
    },
    async ({ body, req, reply }) => {
      const result = await authenticate(pool, body, req.cookies[sessionCookie]);
      reply.setCookie(sessionCookie, result.token, cookie);
      return { user: result.actor };
    },
  );
  http.route(
    {
      method: 'POST',
      path: '/auth/register',
      tags,
      summary: 'Solicitar una cuenta personal',
      body: c.register,
      response: loginReply,
      public: true,
      status: 201,
      limit: 10,
    },
    async ({ body, reply }) => {
      const result = await registerAccount(pool, body);
      reply.setCookie(sessionCookie, result.token, cookie);
      return { user: result.actor };
    },
  );
  http.read(
    {
      method: 'GET',
      path: '/auth/session',
      tags,
      summary: 'Consultar la sesión y los espacios habilitados',
      response: loginReply,
    },
    ({ actor }) => ({ user: actor }),
  );
  http.route(
    {
      method: 'POST',
      path: '/auth/logout',
      tags,
      summary: 'Cerrar la sesión actual',
      response: c.status,
    },
    async ({ req, reply }) => {
      const token = req.cookies[sessionCookie];
      const result = await transaction(pool, async (db) => {
        await readSession(db, token, true);
        return logOut(db, token!);
      });
      reply.clearCookie(sessionCookie, cookie);
      return result;
    },
  );
  http.write(
    {
      method: 'POST',
      path: '/auth/revoke-sessions',
      tags,
      summary: 'Cerrar todas las sesiones de la cuenta',
      response: c.status,
    },
    async ({ db, actor, reply }) => {
      const result = await revokeSessions(db, actor);
      reply.clearCookie(sessionCookie, cookie);
      return result;
    },
  );
  // Selección de espacio por sesión, sin cambiar las demás sesiones de la cuenta.
  http.route(
    {
      method: 'PUT',
      path: '/auth/context',
      tags,
      summary: 'Cambiar de espacio operativo',
      body: c.selectContext,
      response: loginReply,
    },
    async ({ body, req }) => {
      const token = req.cookies[sessionCookie];
      const user = await transaction(pool, async (db) =>
        changeContext(db, await readSession(db, token, true), token!, body),
      );
      return { user };
    },
  );
  http.write(
    {
      method: 'PUT',
      path: '/auth/primary-role',
      tags,
      summary: 'Elegir el rol principal',
      body: c.selectPrimaryRole,
      response: c.result,
    },
    ({ db, actor, body }) => changePrimary(db, actor, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/accounts',
      tags,
      summary: 'Consultar cuentas desde Administración',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) => {
      requireRootAdmin(actor);
      return readPage(pool, query, {
        sql: 'SELECT id,name,username,admin,admin_level,primary_role,state,version,created_at FROM identity.users',
        order: 'created_at DESC,id DESC',
      });
    },
  );
  http.write(
    {
      method: 'PATCH',
      path: '/accounts/:id/state',
      tags,
      summary: 'Suspender, reactivar o dar de baja una cuenta',
      params: c.id,
      body: c.accountState,
      response: c.result,
    },
    ({ db, actor, params, body }) => changeAccount(db, actor, params.id, body),
  );
  http.route(
    {
      method: 'POST',
      path: '/invitations/preview',
      tags,
      summary: 'Verificar una invitación',
      body: c.tokenBody,
      response: z.object({
        role: z.union([c.role, z.literal('ADMIN')]),
        adminLevel: c.adminLevel.nullable().optional(),
        organizationId: c.uuid.nullable(),
        expiresAt: z.iso.datetime(),
      }),
      public: true,
      limit: 20,
    },
    ({ body }) => previewInvite(pool, body.token),
  );
  http.write(
    {
      method: 'POST',
      path: '/invitations',
      tags,
      summary: 'Crear una invitación con token de un solo uso',
      body: c.invitation,
      response: c.result,
      status: 201,
    },
    ({ db, actor, body }) => makeInvitation(db, actor, body, secret),
  );
  http.read(
    {
      method: 'GET',
      path: '/invitations',
      tags,
      summary: 'Consultar invitaciones emitidas',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: `SELECT id,username,kind,invite_admin_level,organization_id,permissions,accepted_by,expires_at,revoked_at,created_at
        FROM identity.invitations
        WHERE $1='ROOT'
          OR ($1='OPERATOR' AND invite_admin_level IS NULL AND NOT succession AND organization_id IS NULL)
          OR (issuer=$2 AND organization_id=$3)`,
        order: 'created_at DESC,id DESC',
        values: [
          actor.role === 'ADMIN' ? (isRootAdmin(actor) ? 'ROOT' : 'OPERATOR') : actor.role,
          actor.id,
          actor.organizationId,
        ],
      }),
  );
  http.read(
    {
      method: 'GET',
      path: '/invitations/:id/link',
      tags,
      summary: 'Volver a obtener el token de una invitación vigente',
      params: c.id,
      response: inviteReply,
    },
    ({ actor, params }) => reopenInvitation(pool, actor, params.id, secret),
  );
  http.write(
    {
      method: 'POST',
      path: '/invitations/accept',
      tags,
      summary: 'Aceptar una invitación en la cuenta actual',
      body: c.tokenBody,
      response: c.result,
    },
    ({ db, actor, body }) => acceptInvitation(db, actor, body.token),
  );
  http.write(
    {
      method: 'POST',
      path: '/invitations/:id/revoke',
      tags,
      summary: 'Revocar una invitación',
      params: c.id,
      response: c.result,
    },
    ({ db, actor, params }) => revokeInvitation(db, actor, params.id),
  );
}
