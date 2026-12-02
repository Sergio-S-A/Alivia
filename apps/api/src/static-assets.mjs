import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const files = new Map();
let bytes = 0;
export function staticAsset(path, origin = '') {
  const stat = statSync(path),
    isHtml = /\.html$/.test(path);
  const key = `${path}:${stat.mtimeMs}:${stat.size}:${isHtml ? origin : ''}`;
  if (files.has(key)) return files.get(key);
  let body = readFileSync(path);
  if (isHtml && origin) {
    const html = body
      .toString('utf8')
      .replace(/content="(\/og-preview\.jpg(?:\?[^"]*)?)"/g, `content="${origin}$1"`)
      .replaceAll('property="og:url" content="/"', `property="og:url" content="${origin}/"`);
    body = Buffer.from(html, 'utf8');
  }
  const compressed = /\.(?:js|css|html|json|geojson|svg|webmanifest)$/.test(path);
  const gzip = compressed ? gzipSync(body) : null;
  const value = {
    body,
    gzip,
    etag: `"${createHash('sha256').update(body).digest('hex')}"`,
    bytes: body.length + (gzip?.length ?? 0),
  };
  if (value.bytes <= 16 * 1024 * 1024) {
    while (files.size && bytes + value.bytes > 16 * 1024 * 1024) {
      const first = files.keys().next().value;
      bytes -= files.get(first).bytes;
      files.delete(first);
    }
    files.set(key, value);
    bytes += value.bytes;
  }
  return value;
}
export function acceptsGzip(header = '') {
  return header
    .split(',')
    .some((part) =>
      /^gzip\s*(?:;\s*q\s*=\s*(?:1(?:\.0*)?|0\.\d*[1-9]\d*))?\s*$/i.test(part.trim()),
    );
}
