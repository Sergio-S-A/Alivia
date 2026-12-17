import { readFileSync, statSync } from 'node:fs';
import {
  brotliCompressSync,
  brotliDecompressSync,
  constants as zlibConstants,
  gzipSync,
  gunzipSync,
} from 'node:zlib';
import { createHash } from 'node:crypto';

const HOME_HERO_PRELOAD =
  '    <link rel="preload" as="image" type="image/webp" fetchpriority="high" imagesrcset="/brand/alivia-landing-hero-640.webp 640w, /brand/alivia-landing-hero-960.webp 960w, /brand/alivia-landing-hero.webp 1440w" imagesizes="(max-width: 72rem) calc(100vw - 2rem), 1120px" />\n';

const files = new Map();
let bytes = 0;

const ENCODING_PATTERNS = {
  br: /^br(?:\s*;\s*q\s*=\s*(?:1(?:\.0{0,3})?|0\.(?:[1-9]\d{0,2}|0[1-9]\d?|00[1-9])))?$/i,
  gzip: /^gzip(?:\s*;\s*q\s*=\s*(?:1(?:\.0{0,3})?|0\.(?:[1-9]\d{0,2}|0[1-9]\d?|00[1-9])))?$/i,
};

function acceptsEncoding(header = '', encoding) {
  const pattern = ENCODING_PATTERNS[encoding];
  if (!pattern || typeof header !== 'string' || header.length > 512) return false;
  return header.split(',').some((part) => pattern.test(part.trim()));
}

// Only Vite JS/CSS is immutable. Verify the optional build artefact once per
// cache fill; a partial or older deployment can safely fall back to compression.
function prepared(path, body, extension, decompress) {
  if (!/\.(?:js|css)$/.test(path)) return null;
  try {
    const bytes = readFileSync(path + extension);
    return decompress(bytes, { maxOutputLength: body.length || 1 }).equals(body) ? bytes : null;
  } catch {
    return null;
  }
}

export function staticAsset(path, origin = '', isHome = false) {
  const stat = statSync(path),
    isHtml = /\.html$/.test(path);
  const key = `${path}:${stat.mtimeMs}:${stat.size}:${isHtml ? `${origin}:${isHome ? 'home' : 'app'}` : ''}`;
  if (files.has(key)) return files.get(key);
  let body = readFileSync(path);
  if (isHtml) {
    let html = body.toString('utf8');
    if (origin) {
      html = html
        .replace(/content="(\/og-preview\.jpg(?:\?[^"]*)?)"/g, `content="${origin}$1"`)
        .replaceAll('property="og:url" content="/"', `property="og:url" content="${origin}/"`);
    }
    if (isHome) {
      html = html.replace('  </head>', `${HOME_HERO_PRELOAD}  </head>`);
    }
    body = Buffer.from(html, 'utf8');
  }
  const compressed = /\.(?:js|css|html|json|geojson|svg|webmanifest)$/.test(path);
  const brotli = compressed
    ? (prepared(path, body, '.br', brotliDecompressSync) ??
      brotliCompressSync(body, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
          [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
        },
      }))
    : null;
  const gzip = compressed ? (prepared(path, body, '.gz', gunzipSync) ?? gzipSync(body)) : null;
  const hash = createHash('sha256').update(body).digest('hex');
  const value = {
    body,
    brotli,
    gzip,
    etag: `"${hash}"`,
    brotliEtag: `"${hash}-br"`,
    gzipEtag: `"${hash}-gz"`,
    bytes: body.length + (brotli?.length ?? 0) + (gzip?.length ?? 0),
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

export function acceptsBrotli(header = '') {
  return acceptsEncoding(header, 'br');
}

export function acceptsGzip(header = '') {
  return acceptsEncoding(header, 'gzip');
}
