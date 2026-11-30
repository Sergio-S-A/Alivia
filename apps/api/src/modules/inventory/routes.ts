import * as c from '@alivia/contracts/api';
import type { Http } from '../../infra/http.ts';
import { fail, readPage, required, type Pool } from '../../infra/database.ts';
import { need } from '../identity/permissions.ts';
import {
  addLot,
  assignmentLines,
  commit,
  prepareAssignment,
  resolveReservation,
  setCap,
  updateLot,
} from './repository.ts';

export function inventoryRoutes(http: Http, pool: Pool) {
  const tags = ['Inventario y aportes'];
  http.read(
    {
      method: 'GET',
      path: '/lots',
      tags,
      summary: 'Consultar lotes propios, disponibilidad y vencimiento',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) => {
      const orgId = need(actor, 'ONG', 'inventory');
      return readPage(pool, query, {
        sql: `SELECT *, CASE WHEN condition='APTO' AND
        (expiry IS NULL OR expiry>(now() AT TIME ZONE 'UTC')::date) THEN physical-reserved ELSE 0 END AS available
        FROM logistics.lots WHERE ngo_id=$1`,
        order: 'created_at DESC,id DESC',
        values: [orgId],
      });
    },
  );
  http.write(
    {
      method: 'POST',
      path: '/lots',
      tags,
      summary: 'Registrar un lote de inventario',
      body: c.addStock,
      response: c.result,
      status: 201,
    },
    ({ db, actor, body }) => addLot(db, actor, body),
  );
  http.write(
    {
      method: 'PATCH',
      path: '/lots/:id',
      tags,
      summary: 'Conciliar una cantidad física o condición',
      params: c.id,
      body: c.editStock,
      response: c.result,
    },
    ({ db, actor, params, body }) => updateLot(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'PUT',
      path: '/stock/caps',
      tags,
      summary: 'Definir o retirar un tope por solicitud',
      body: c.stockCap,
      response: c.result,
    },
    ({ db, actor, body }) => setCap(db, actor, body),
  );
  http.read(
    {
      method: 'GET',
      path: '/stock',
      tags,
      summary: 'Consultar saldo físico, reservado, disponible y tope por almacén',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) => {
      if (
        actor.role !== 'ONG' ||
        !actor.organizationId ||
        !actor.permissions.some((p) => ['inventory', 'contributions', 'deliveries'].includes(p))
      )
        fail(403, 'La cuenta no tiene permiso para consultar inventario.');
      return readPage(pool, query, {
        sql: `SELECT w.id AS warehouse_id,p.id AS product_id,p.name,c.max_quantity AS cap,
        coalesce(sum(l.physical),0) AS physical,coalesce(sum(l.reserved),0) AS reserved,
        coalesce(sum(l.physical-l.reserved) FILTER(WHERE l.condition='APTO' AND
          (l.expiry IS NULL OR l.expiry>(now() AT TIME ZONE 'UTC')::date)),0) AS available FROM org.places w
        CROSS JOIN logistics.products p LEFT JOIN logistics.lots l ON l.warehouse_id=w.id AND l.product_id=p.id
        LEFT JOIN logistics.caps c ON c.ngo_id=w.organization_id AND c.product_id=p.id
        WHERE w.organization_id=$1 AND w.active GROUP BY w.id,p.id,c.max_quantity`,
        order: 'warehouse_id,product_id',
        values: [actor.organizationId],
      });
    },
  );
  http.read(
    {
      method: 'GET',
      path: '/assignments',
      tags,
      summary: 'Consultar aportes confirmados del espacio',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: `SELECT a.id,a.request_id,a.state,a.version,a.created_at,a.prepared_at FROM logistics.assignments a
      JOIN logistics.requests r ON r.id=a.request_id WHERE $1='ADMIN' OR $1='ONG' AND a.ngo_id=$2 OR $1='COM' AND r.community_id=$2
      OR $1='BRI' AND EXISTS (SELECT 1 FROM logistics.dispatches d WHERE d.assignment_id=a.id AND d.brigade_id=$2)`,
        order: 'created_at DESC,id DESC',
        values: [actor.role, actor.organizationId],
      }),
  );
  http.read(
    {
      method: 'GET',
      path: '/assignments/:id',
      tags,
      summary: 'Consultar las cantidades de un aporte',
      params: c.id,
      response: c.row,
    },
    async ({ actor, params }) => {
      const row = await required(
        pool,
        `SELECT a.id,a.request_id,a.state,a.version,a.created_at,a.prepared_at FROM logistics.assignments a
        JOIN logistics.requests r ON r.id=a.request_id WHERE a.id=$1 AND ($2='ADMIN' OR $2='ONG' AND a.ngo_id=$3
         OR $2='COM' AND r.community_id=$3 OR $2='BRI' AND EXISTS (SELECT 1 FROM logistics.dispatches d WHERE d.assignment_id=a.id AND d.brigade_id=$3))`,
        [params.id, actor.role, actor.organizationId],
      );
      return { ...row, lines: await assignmentLines(pool, params.id) };
    },
  );
  http.write(
    {
      method: 'POST',
      path: '/requests/:id/commit',
      tags,
      summary: 'Comprometer apoyo y reservar los lotes en una transacción',
      params: c.id,
      body: c.commitSupport,
      response: c.result,
      status: 201,
    },
    ({ db, actor, params, body }) => commit(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/assignments/:id/prepare',
      tags,
      summary: 'Confirmar que los bienes están preparados',
      params: c.id,
      body: c.prepare,
      response: c.result,
    },
    ({ db, actor, params, body }) => prepareAssignment(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/assignments/:id/reservation',
      tags,
      summary: 'Liberar o sustituir los lotes reservados',
      params: c.id,
      body: c.reservation,
      response: c.result,
    },
    ({ db, actor, params, body }) => resolveReservation(db, actor, params.id, body),
  );
}
