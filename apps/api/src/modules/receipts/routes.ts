import * as c from '@alivia/contracts/api';
import type { Http } from '../../infra/http.ts';
import { readPage, required, type Pool } from '../../infra/database.ts';
import type { ObjectStorage } from '../../infra/storage.ts';
import {
  authorizeReplacement,
  confirmEvidenceUploads,
  receiveDispatch,
  reserveUpload,
  signedDownload,
  signedUpload,
} from './repository.ts';

export function receiptRoutes(http: Http, pool: Pool, storage?: ObjectStorage) {
  const tags = ['Recepciones y evidencias'];
  http.read(
    {
      method: 'GET',
      path: '/receipts',
      tags,
      summary: 'Consultar recepciones del espacio operativo',
      query: c.pagination,
      response: c.pageOf(c.row),
    },
    ({ actor, query }) =>
      readPage(pool, query, {
        sql: `SELECT x.id,x.dispatch_id,x.confirmed_at,x.final,x.version FROM logistics.receipts x
      JOIN logistics.dispatches d ON d.id=x.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id
      JOIN logistics.requests r ON r.id=a.request_id WHERE $1='ADMIN' OR $1='COM' AND r.community_id=$2 OR $1='ONG' AND a.ngo_id=$2
        OR $1='BRI' AND d.brigade_id=$2`,
        order: 'confirmed_at DESC,id DESC',
        values: [actor.role, actor.organizationId],
      }),
  );
  http.read(
    {
      method: 'GET',
      path: '/receipts/:id',
      tags,
      summary: 'Consultar la conciliación autorizada de una recepción',
      params: c.id,
      response: c.row,
    },
    async ({ actor, params }) => {
      const row = await required(
        pool,
        `SELECT x.id,x.dispatch_id,x.confirmed_at,x.final,x.version FROM logistics.receipts x
        JOIN logistics.dispatches d ON d.id=x.dispatch_id JOIN logistics.assignments a ON a.id=d.assignment_id JOIN logistics.requests r ON r.id=a.request_id
        WHERE x.id=$1 AND ($2='COM' AND r.community_id=$3 OR $2='ONG' AND a.ngo_id=$3 OR $2='BRI' AND d.brigade_id=$3 OR $2='ADMIN')`,
        [params.id, actor.role, actor.organizationId],
      );
      const { rows: lines } = await pool.query(
        `SELECT product_id,conforming,damaged,wrong,missing,excluded_before FROM logistics.receipt_lines
        WHERE receipt_id=$1 ORDER BY product_id`,
        [params.id],
      );
      const { rows: files } = await pool.query(
        'SELECT id,file_name,mime_type,size_bytes FROM logistics.evidence_files WHERE receipt_id=$1 ORDER BY created_at,id',
        [params.id],
      );
      return { ...row, lines, files: actor.role === 'ADMIN' ? [] : files };
    },
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/receipts',
      tags,
      summary: 'Registrar un conteo parcial o confirmar la recepción final',
      params: c.id,
      body: c.receive,
      response: c.result,
    },
    ({ db, actor, params, body }) => receiveDispatch(db, actor, params.id, body, storage, true),
    ({ actor, params, body, req }) =>
      confirmEvidenceUploads(
        pool,
        actor,
        params.id,
        body.evidenceIds,
        storage,
        typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : undefined,
      ),
  );
  http.write(
    {
      method: 'POST',
      path: '/receipts/:id/replacements',
      tags,
      summary: 'Autorizar la reposición de diferencias conciliadas',
      params: c.id,
      body: c.replacement,
      response: c.result,
    },
    ({ db, actor, params, body }) => authorizeReplacement(db, actor, params.id, body),
  );
  http.write(
    {
      method: 'POST',
      path: '/dispatches/:id/evidence',
      tags,
      summary: 'Reservar una carga privada para la recepción',
      params: c.id,
      body: c.evidenceUpload,
      response: c.result,
      status: 201,
      limit: 20,
    },
    ({ db, actor, params, body }) => reserveUpload(db, actor, params.id, body, storage),
  );
  http.read(
    {
      method: 'GET',
      path: '/evidence/:id/upload-url',
      tags,
      summary: 'Obtener una URL temporal para subir una evidencia',
      params: c.id,
      response: c.signedUpload,
      limit: 30,
    },
    ({ actor, params }) => signedUpload(pool, actor, params.id, storage),
  );
  http.read(
    {
      method: 'GET',
      path: '/evidence/:id/download-url',
      tags,
      summary: 'Obtener una URL temporal para descargar evidencia autorizada',
      params: c.id,
      response: c.signedDownload,
      limit: 30,
    },
    ({ actor, params }) => signedDownload(pool, actor, params.id, storage),
  );
}
