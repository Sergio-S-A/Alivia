import * as c from '@alivia/contracts/api';
import { z } from 'zod';
import type { Http } from '../../infra/http.ts';
import { readPage, fail, type Pool } from '../../infra/database.ts';
import {
  applyForOrganization,
  decideAdmission,
  handOverOrganization,
  savePlace,
  setOrganizationActive,
  updateMember,
  updateOrganization,
} from './repository.ts';

export function organizationRoutes(http: Http, pool: Pool) {
  const tags = ['Organizaciones'];
  const approval = c.result.extend({ organizationId: c.uuid.optional() });
  const membershipParams = z.object({ id: c.uuid, memberId: c.uuid });
  http.write(
    {
      method: 'POST',
      path: '/admissions',
      tags,
      summary: 'Solicitar el registro de una organización de Piura',
      body: c.admission,
      response: approval,
      status: 201,
    },
    ({ db, actor, body }) => applyForOrganization(db, actor, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/admissions',
      tags,
      summary: 'Consultar solicitudes de alta autorizadas',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: "SELECT * FROM org.admissions WHERE $1='ADMIN' OR applicant_id=$2",
        order: 'created_at DESC,id DESC',
        values: [actor.role, actor.id],
      }),
  );
  http.write(
    {
      method: 'POST',
      path: '/admissions/:id/review',
      tags,
      summary: 'Aprobar o rechazar un alta',
      params: c.id,
      body: c.reviewAdmission,
      response: approval,
    },
    ({ db, actor, params, body }) => decideAdmission(db, actor, params.id, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/organizations',
      tags,
      summary: 'Consultar organizaciones habilitadas para la cuenta',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: `SELECT o.* FROM org.organizations o WHERE $1='ADMIN' OR EXISTS
      (SELECT 1 FROM org.memberships m WHERE m.organization_id=o.id AND m.user_id=$2 AND m.active)`,
        order: 'name,id',
        values: [actor.role, actor.id],
      }),
  );
  http.write(
    {
      method: 'PATCH',
      path: '/organizations/:id',
      tags,
      summary: 'Editar el perfil de la organización',
      params: c.id,
      body: c.editOrganization,
      response: c.result,
    },
    ({ db, actor, params, body }) => updateOrganization(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'PATCH',
      path: '/organizations/:id/state',
      tags,
      summary: 'Cambiar el estado de una organización',
      params: c.id,
      body: c.activeOrganization,
      response: c.result,
    },
    ({ db, actor, params, body }) => setOrganizationActive(db, actor, params.id, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/organizations/:id/members',
      tags,
      summary: 'Consultar integrantes autorizados',
      params: c.id,
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, params, query }) => {
      if (
        actor.role !== 'ADMIN' &&
        (actor.organizationId !== params.id || !actor.permissions.includes('members'))
      )
        fail(403, 'Tu cuenta no administra este equipo.');
      return readPage(pool, query, {
        sql: `SELECT m.id,m.user_id,u.name,u.username,m.responsible,m.permissions,m.active,m.version,m.created_at
        FROM org.memberships m JOIN identity.users u ON u.id=m.user_id WHERE m.organization_id=$1`,
        order: 'created_at DESC,id DESC',
        values: [params.id],
      });
    },
  );
  http.write(
    {
      method: 'PATCH',
      path: '/organizations/:id/members/:memberId',
      tags,
      summary: 'Actualizar permisos o retirar a un integrante',
      params: membershipParams,
      body: c.editMembership,
      response: c.result,
    },
    ({ db, actor, params, body }) => updateMember(db, actor, params.id, params.memberId, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/organizations/:id/transfer',
      tags,
      summary: 'Transferir la responsabilidad de una organización',
      params: c.id,
      body: c.transferResponsible,
      response: c.result,
    },
    ({ db, actor, params, body }) => handOverOrganization(db, actor, params.id, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/places',
      tags,
      summary: 'Consultar puntos de ayuda o almacenes del espacio activo',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: "SELECT * FROM org.places WHERE $1='ADMIN' OR organization_id=$2",
        order: 'name,id',
        values: [actor.role, actor.organizationId],
      }),
  );
  http.write(
    {
      method: 'POST',
      path: '/places',
      tags,
      summary: 'Registrar un punto de ayuda o almacén',
      body: c.place,
      response: c.result,
      status: 201,
    },
    ({ db, actor, body }) => savePlace(db, actor, body),
  );
  http.write(
    {
      method: 'PATCH',
      path: '/places/:id',
      tags,
      summary: 'Editar o desactivar un punto de ayuda o almacén',
      params: c.id,
      body: c.editPlace,
      response: c.result,
    },
    ({ db, actor, params, body }) => savePlace(db, actor, body, params.id),
  );
}
