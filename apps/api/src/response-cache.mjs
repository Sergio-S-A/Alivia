import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { acceptsGzip } from './static-assets.mjs';

export class ResponseCache {
  #entries = new Map();
  #bytes = 0;
  constructor(maxBytes = 24 * 1024 * 1024) {
    this.maxBytes = maxBytes;
  }
  get(key, create) {
    let entry = this.#entries.get(key);
    if (entry) {
      this.#entries.delete(key);
      this.#entries.set(key, entry);
      return entry;
    }
    const json = Buffer.from(JSON.stringify(create())),
      gzip = gzipSync(json);
    entry = {
      json,
      gzip,
      etag: `"${createHash('sha256').update(json).digest('hex')}"`,
      bytes: json.length + gzip.length,
    };
    if (entry.bytes <= this.maxBytes) {
      while (this.#bytes + entry.bytes > this.maxBytes && this.#entries.size) {
        const first = this.#entries.keys().next().value;
        this.#bytes -= this.#entries.get(first).bytes;
        this.#entries.delete(first);
      }
      this.#entries.set(key, entry);
      this.#bytes += entry.bytes;
    }
    return entry;
  }
  clear() {
    this.#entries.clear();
    this.#bytes = 0;
  }
}

export function sendCachedJson(
  req,
  res,
  entry,
  { publicCache = false, maxAge = 15, swr = 60 } = {},
) {
  res.setHeader('ETag', entry.etag);
  res.setHeader(
    'Cache-Control',
    publicCache ? `public, max-age=${maxAge}, stale-while-revalidate=${swr}` : 'private, no-cache',
  );
  res.setHeader('Vary', publicCache ? 'Accept-Encoding' : 'Cookie, Accept-Encoding');
  if (req.headers['if-none-match'] === entry.etag) {
    res.writeHead(304);
    res.end();
    return;
  }
  const compressed = acceptsGzip(req.headers['accept-encoding']);
  const buffer = compressed ? entry.gzip : entry.json;
  if (compressed) res.setHeader('Content-Encoding', 'gzip');
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buffer.length,
  });
  res.end(req.method === 'HEAD' ? undefined : buffer);
}
