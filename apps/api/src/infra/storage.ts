import { createHash, timingSafeEqual } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { fail } from './database.ts';

export interface ObjectStoreConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle?: boolean;
}
export interface Attachment {
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  file_name: string;
}
const signedLifetime = 300;
const magic: Record<string, (file: Buffer) => boolean> = {
  'image/jpeg': (file) => file.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
  'image/png': (file) => file.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/webp': (file) =>
    file.toString('ascii', 0, 4) === 'RIFF' && file.toString('ascii', 8, 12) === 'WEBP',
  'application/pdf': (file) => file.toString('ascii', 0, 5) === '%PDF-',
};
const staging = (key: string) => 'staged/' + key;
function disposition(name: string) {
  const safe = name.replace(/[^A-Za-z0-9._ -]/g, '_');
  return `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`;
}

export function objectStorage(config: ObjectStoreConfig) {
  const client = new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    forcePathStyle: config.pathStyle ?? true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
  });
  const base = { Bucket: config.bucket };
  return {
    async upload(file: Attachment, validity: Date) {
      const expiresIn = Math.min(
        signedLifetime,
        Math.floor((validity.getTime() - Date.now()) / 1000),
      );
      if (expiresIn < 1) fail(410, 'La autorización de carga venció.');
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({
          ...base,
          Key: staging(file.storage_key),
          ContentType: file.mime_type,
          ContentLength: file.size_bytes,
        }),
        { expiresIn, signableHeaders: new Set(['content-type', 'content-length']) },
      );
      return { url, headers: { 'Content-Type': file.mime_type }, expiresIn };
    },
    async confirm(file: Attachment) {
      let stored;
      try {
        stored = await client.send(
          new GetObjectCommand({ ...base, Key: staging(file.storage_key) }),
          { abortSignal: AbortSignal.timeout(5000) },
        );
      } catch (error) {
        if (
          (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404
        )
          fail(409, 'Sube la evidencia antes de registrarla.');
        fail(503, 'El almacenamiento de evidencias no está disponible.');
      }
      if (!stored.Body) fail(409, 'Sube la evidencia antes de registrarla.');
      const chunks: Buffer[] = [];
      let received = 0;
      for await (const chunk of stored.Body as AsyncIterable<Uint8Array>) {
        received += chunk.byteLength;
        if (received > file.size_bytes) fail(422, 'El tamaño de la evidencia no coincide.');
        chunks.push(Buffer.from(chunk));
      }
      const bytes = Buffer.concat(chunks);
      if (
        received !== file.size_bytes ||
        stored.ContentType !== file.mime_type ||
        !magic[file.mime_type]?.(bytes) ||
        !timingSafeEqual(
          createHash('sha256').update(bytes).digest(),
          Buffer.from(file.sha256, 'hex'),
        )
      )
        fail(422, 'La evidencia no coincide con el formato, tamaño o huella declarados.');
      // La carga firmada solo apunta a staging. El objeto aceptado usa una clave privada.
      await client.send(
        new PutObjectCommand({
          ...base,
          Key: file.storage_key,
          Body: bytes,
          ContentLength: bytes.length,
          ContentType: file.mime_type,
          ContentDisposition: disposition(file.file_name),
        }),
        { abortSignal: AbortSignal.timeout(5000) },
      );
    },
    download(file: Attachment) {
      return getSignedUrl(client, new GetObjectCommand({ ...base, Key: file.storage_key }), {
        expiresIn: signedLifetime,
      }).then((url) => ({ url, expiresIn: signedLifetime }));
    },
    close() {
      client.destroy();
    },
  };
}
export type ObjectStorage = ReturnType<typeof objectStorage>;
