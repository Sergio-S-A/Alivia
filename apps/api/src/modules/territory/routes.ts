import { createHash } from 'node:crypto';
import { z } from 'zod';
import * as c from '@alivia/contracts/api';
import type { Http } from '../../infra/http.ts';
import { readPage, type Pool } from '../../infra/database.ts';
import { compressedDistrict, districtCollection, territoryRows } from './repository.ts';

export function territoryRoutes(http: Http, pool: Pool) {
  const tags = ['Catálogos'];
  http.route(
    {
      method: 'GET',
      path: '/territory/:level',
      tags,
      summary: 'Consultar el catálogo administrativo de Piura',
      params: z.object({ level: z.enum(['departments', 'provinces', 'districts']) }),
      query: z.object({ parent: z.string().optional() }),
      response: z.object({ version: z.string(), items: z.array(c.row) }),
      public: true,
    },
    ({ params, query }) => territoryRows(params.level, query.parent),
  );
  http.route(
    {
      method: 'GET',
      path: '/territory/district/:code',
      tags,
      summary: 'Consultar el límite de referencia de un distrito de Piura',
      params: z.object({ code: z.string().regex(/^20[0-9]{4}$/) }),
      response: c.row,
      public: true,
    },
    ({ params, req, reply }) => {
      const bytes = compressedDistrict(params.code);
      const tag = '"' + createHash('sha256').update(bytes).digest('hex') + '"';
      reply
        .header('ETag', tag)
        .header('Vary', 'Accept-Encoding')
        .header('Cache-Control', 'public, max-age=3600');
      if (req.headers['if-none-match'] === tag) return reply.code(304).send();
      if (/(?:^|,\s*)gzip(?:,|$)/i.test(req.headers['accept-encoding'] ?? ''))
        return reply.header('Content-Encoding', 'gzip').type('application/json').send(bytes);
      return districtCollection(params.code);
    },
  );
  http.route(
    {
      method: 'GET',
      path: '/products',
      tags,
      summary: 'Consultar los productos del catálogo',
      query: c.pagination,
      response: c.pageOf(c.row),
      public: true,
    },
    ({ query }) =>
      readPage(pool, query, {
        sql: 'SELECT id,name,unit,category,expires FROM logistics.products',
        order: 'name,id',
      }),
  );
}
