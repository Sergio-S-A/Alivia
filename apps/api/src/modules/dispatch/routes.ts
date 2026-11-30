import * as c from '@alivia/contracts/api';
import type { Http } from '../../infra/http.ts';
import { readPage, required, type Pool } from '../../infra/database.ts';
import { need } from '../identity/permissions.ts';
import {
  acceptReturn,
  acceptTransfer,
  askReturn,
  claimDispatch,
  dispatchLines,
  offerTransfer,
  recordLoss,
  registerArrival,
  reportIncident,
  resumeDispatch,
  verifyDispatchRoute,
  withdrawDispatch,
} from './repository.ts';

export function dispatchRoutes(http: Http, pool: Pool) {
  const tags = ['Traslados'];
  http.read(
    {
      method: 'GET',
      path: '/pickups',
      tags,
      summary: 'Consultar cargas disponibles para una brigada',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) => {
      need(actor, 'BRI', 'transfers');
      return readPage(pool, query, {
        sql: `SELECT a.id,a.version,a.request_id,a.prepared_at,r.destination_name,r.destination_latitude,r.destination_longitude,
        a.origin_name,a.origin_latitude,a.origin_longitude FROM logistics.assignments a JOIN logistics.requests r ON r.id=a.request_id
        WHERE a.state='PREPARADA' AND r.legacy_case_state IS DISTINCT FROM 'FINALIZADA'`,
        order: 'prepared_at,id',
      });
    },
  );
  http.read(
    {
      method: 'GET',
      path: '/dispatches',
      tags,
      summary: 'Consultar traslados del espacio activo',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: `SELECT d.id,d.brigade_id,a.request_id,d.state,d.version,d.created_at,d.arrived_at,d.withdrawn_at
      FROM logistics.dispatches d JOIN logistics.assignments a ON a.id=d.assignment_id JOIN logistics.requests r ON r.id=a.request_id
      WHERE $1='ADMIN' OR $1='COM' AND r.community_id=$2 OR $1='ONG' AND a.ngo_id=$2 OR
      $1='BRI' AND (d.brigade_id=$2 OR EXISTS (SELECT 1 FROM logistics.handoffs h
        WHERE h.dispatch_id=d.id AND h.to_brigade=$2 AND h.accepted_by IS NULL))`,
        order: 'created_at DESC,id DESC',
        values: [actor.role, actor.organizationId],
      }),
  );
  http.read(
    {
      method: 'GET',
      path: '/dispatches/:id',
      tags,
      summary: 'Consultar custodia, origen, destino y carga autorizados',
      params: c.id,
      response: c.row,
    },
    async ({ actor, params }) => {
      const d = await required(
        pool,
        `SELECT d.*,a.request_id,a.origin_name,a.origin_latitude,a.origin_longitude,a.origin_reference,
        r.destination_name,r.destination_reference,r.destination_latitude,r.destination_longitude
        FROM logistics.dispatches d JOIN logistics.assignments a ON a.id=d.assignment_id JOIN logistics.requests r ON r.id=a.request_id WHERE d.id=$1
        AND ($2='ADMIN' OR $2='COM' AND r.community_id=$3 OR $2='ONG' AND a.ngo_id=$3 OR
          $2='BRI' AND (d.brigade_id=$3 OR EXISTS (SELECT 1 FROM logistics.handoffs h
            WHERE h.dispatch_id=d.id AND h.to_brigade=$3 AND h.accepted_by IS NULL)))`,
        [params.id, actor.role, actor.organizationId],
      );
      const { rows } = await pool.query(
        `SELECT x.id,x.created_at,x.reason,x.location,jsonb_agg(jsonb_build_object(
        'productId',l.product_id,'quantity',l.quantity) ORDER BY l.product_id) AS lines FROM logistics.returns x
        JOIN logistics.return_lines l ON l.return_id=x.id WHERE x.dispatch_id=$1 AND x.accepted_by IS NULL GROUP BY x.id`,
        [params.id],
      );
      const { rows: handoffs } = await pool.query(
        'SELECT id,from_brigade,to_brigade,reason,location FROM logistics.handoffs WHERE dispatch_id=$1 AND accepted_by IS NULL',
        [params.id],
      );
      return {
        ...d,
        lines: await dispatchLines(pool, params.id),
        pendingReturn: rows[0] ?? null,
        pendingHandoff: handoffs[0] ?? null,
      };
    },
  );
  http.write(
    {
      method: 'POST',
      path: '/pickups/:id/claim',
      tags,
      summary: 'Asumir una carga preparada',
      params: c.id,
      body: c.claim,
      response: c.result,
      status: 201,
    },
    ({ db, actor, params, body }) => claimDispatch(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/route-verification',
      tags,
      summary: 'Registrar la verificación humana de la vía',
      params: c.id,
      body: c.verifyRoute,
      response: c.result,
    },
    ({ db, actor, params, body }) => verifyDispatchRoute(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/withdraw',
      tags,
      summary: 'Confirmar el retiro completo, parcial o imposible',
      params: c.id,
      body: c.withdraw,
      response: c.result,
    },
    ({ db, actor, params, body }) => withdrawDispatch(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/arrive',
      tags,
      summary: 'Registrar la llegada al destino',
      params: c.id,
      body: c.arrive,
      response: c.result,
    },
    ({ db, actor, params, body }) => registerArrival(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/incidents',
      tags,
      summary: 'Registrar una incidencia de traslado',
      params: c.id,
      body: c.incident,
      response: c.result,
    },
    ({ db, actor, params, body }) => reportIncident(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/resume',
      tags,
      summary: 'Reanudar tras verificar la vía',
      params: c.id,
      body: c.resume,
      response: c.result,
    },
    ({ db, actor, params, body }) => resumeDispatch(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/handoffs',
      tags,
      summary: 'Ofrecer la custodia a otra brigada',
      params: c.id,
      body: c.offerHandoff,
      response: c.result,
    },
    ({ db, actor, params, body }) => offerTransfer(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/handoffs/accept',
      tags,
      summary: 'Aceptar la custodia transferida',
      params: c.id,
      body: c.resume,
      response: c.result,
    },
    ({ db, actor, params, body }) => acceptTransfer(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/returns',
      tags,
      summary: 'Solicitar una devolución a la ONG',
      params: c.id,
      body: c.requestReturn,
      response: c.result.extend({ returnId: c.uuid }),
    },
    ({ db, actor, params, body }) => askReturn(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/returns/accept',
      tags,
      summary: 'Confirmar la devolución e ingresar a cuarentena',
      params: c.id,
      body: c.finalizeReturn,
      response: c.result,
    },
    ({ db, actor, params, body }) => acceptReturn(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/losses',
      tags,
      summary: 'Conciliar una pérdida bajo custodia',
      params: c.id,
      body: c.requestReturn,
      response: c.result,
    },
    ({ db, actor, params, body }) => recordLoss(db, actor, params.id, body),
  );
}
