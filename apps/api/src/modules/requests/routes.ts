import * as c from '@alivia/contracts/api';
import { z } from 'zod';
import type { Http } from '../../infra/http.ts';
import { fail, readPage, type Pool } from '../../infra/database.ts';
import { correctRequest, detailedRequest, requestProjection, submitRequest } from './repository.ts';

export function requestRoutes(http: Http, pool: Pool) {
  const tags = ['Necesidades'];
  const lists = c.pagination.extend({ status: z.enum(['pending', 'all']).default('pending') });
  http.read(
    {
      method: 'GET',
      path: '/requests',
      tags,
      summary: 'Consultar necesidades priorizadas y su saldo',
      query: lists,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) => {
      if (actor.role === 'PENDING') fail(403, 'Completa el alta antes de operar.');
      return readPage(pool, query, {
        sql: `SELECT id,version,community_id,public_code,destination_name,created_at,balance,priority_rank FROM (${requestProjection()}) r WHERE
          ($1='ADMIN' OR $1='COM' AND community_id=$2 OR
           $1='ONG' AND (legacy_case_state IS NULL AND EXISTS (SELECT 1 FROM logistics.request_balances b WHERE b.request_id=r.id AND b.pending>0) OR
             EXISTS (SELECT 1 FROM logistics.assignments a WHERE a.request_id=r.id AND a.ngo_id=$2)) OR
           $1='BRI' AND EXISTS (SELECT 1 FROM logistics.assignments a JOIN logistics.dispatches d ON d.assignment_id=a.id
             WHERE a.request_id=r.id AND d.brigade_id=$2))
          AND ($3='all' OR legacy_case_state IS NULL AND EXISTS (SELECT 1 FROM logistics.request_balances b WHERE b.request_id=r.id AND b.pending>0))`,
        order: 'priority_rank,created_at,id',
        values: [actor.role, actor.organizationId, query.status],
      });
    },
  );
  http.read(
    {
      method: 'GET',
      path: '/requests/:id',
      tags,
      summary: 'Consultar una necesidad y sus cantidades',
      params: c.id,
      response: c.row,
    },
    ({ actor, params }) => detailedRequest(pool, actor, params.id),
  );
  http.write(
    {
      method: 'POST',
      path: '/requests',
      tags,
      summary: 'Registrar una necesidad con destino confirmado',
      body: c.createRequest,
      response: c.result.extend({ code: z.string() }),
      status: 201,
    },
    ({ db, actor, body }) => submitRequest(db, actor, body),
  );
  http.write(
    {
      method: 'PATCH',
      path: '/requests/:id',
      tags,
      summary: 'Corregir las cantidades de la solicitud con trazabilidad',
      params: c.id,
      body: c.amendRequest,
      response: c.result,
    },
    ({ db, actor, params, body }) => correctRequest(db, actor, params.id, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/requests/:id/revisions',
      tags,
      summary: 'Consultar las revisiones de una necesidad',
      params: c.id,
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    async ({ actor, params, query }) => {
      await detailedRequest(pool, actor, params.id);
      if (actor.role !== 'COM' && actor.role !== 'ADMIN')
        fail(403, 'Consulta reservada a la comunidad y Administración.');
      return readPage(pool, query, {
        sql: `SELECT r.*, coalesce((SELECT jsonb_agg(jsonb_build_object('productId',l.product_id,'quantity',l.quantity)
        ORDER BY l.product_id) FROM logistics.request_revision_lines l WHERE l.request_id=r.request_id AND l.version=r.version),'[]') AS lines
        FROM logistics.request_revisions r WHERE request_id=$1`,
        order: 'version DESC',
        values: [params.id],
      });
    },
  );
}
