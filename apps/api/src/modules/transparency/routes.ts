import * as c from '@alivia/contracts/api';
import { z } from 'zod';
import { readPage, type Pool } from '../../infra/database.ts';
import type { Http } from '../../infra/http.ts';
import { requireAdmin } from '../identity/permissions.ts';
import { listCases, listPublicEvents, publicCsv, receiptDocument, trackCase } from './read.ts';

const publicTags = ['Transparencia pública'];
const eventQuery = c.pagination.extend({
  category: z.enum(['solicitudes', 'aportes', 'traslados', 'entregas', 'incidencias']).optional(),
});
export function transparencyRoutes(http: Http, pool: Pool) {
  http.route(
    {
      method: 'GET',
      path: '/public/cases',
      tags: publicTags,
      summary: 'Consultar casos con cantidades agregadas por distrito',
      query: c.pagination.extend({ stage: z.enum(['open', 'transit', 'delivered']).optional() }),
      response: c.pageOf(c.publicCase),
      public: true,
      limit: 90,
    },
    ({ query }) => listCases(pool, query, query.stage),
  );
  http.route(
    {
      method: 'GET',
      path: '/public/track/:code',
      tags: publicTags,
      summary: 'Rastrear ayuda con el código de la solicitud',
      params: c.publicCode,
      response: c.publicTrack,
      public: true,
      limit: 30,
    },
    ({ params }) => trackCase(pool, params.code),
  );
  http.route(
    {
      method: 'GET',
      path: '/public/transactions',
      tags: publicTags,
      summary: 'Consultar el registro público de operaciones',
      query: eventQuery,
      response: c.pageOf(c.publicEvent),
      public: true,
      limit: 90,
    },
    ({ query }) => listPublicEvents(pool, query, query.category),
  );
  http.route(
    {
      method: 'GET',
      path: '/public/transactions.csv',
      tags: publicTags,
      summary: 'Descargar el registro público como CSV',
      query: eventQuery,
      response: z.string(),
      binary: 'text/csv',
      public: true,
      limit: 20,
    },
    async ({ query, reply }) => {
      const result = await listPublicEvents(pool, query, query.category);
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="alivia-transacciones.csv"')
        .send(publicCsv(result.items));
    },
  );
  const formats = [
    { suffix: 'pdf', mime: 'application/pdf', name: 'acta', excel: false },
    {
      suffix: 'xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      name: 'manifiesto',
      excel: true,
    },
  ];
  for (const format of formats)
    http.read(
      {
        method: 'GET',
        path: `/receipts/:id/${format.name}.${format.suffix}`,
        tags: ['Comprobantes'],
        summary: `Descargar ${format.name} de una recepción final`,
        params: c.id,
        response: z.string().meta({ format: 'binary' }),
        binary: format.mime,
        limit: 20,
      },
      async ({ actor, params, reply }) => {
        const result = await receiptDocument(pool, actor, params.id, format.excel);
        return reply
          .type(format.mime)
          .header(
            'Content-Disposition',
            `attachment; filename="${result.code}-${format.name}.${format.suffix}"`,
          )
          .send(result.file);
      },
    );
  http.read(
    {
      method: 'GET',
      path: '/audit',
      tags: ['Administración'],
      summary: 'Consultar el registro de auditoría',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) => {
      requireAdmin(actor);
      return readPage(pool, query, { sql: 'SELECT * FROM audit.events', order: 'seq DESC' });
    },
  );
}
