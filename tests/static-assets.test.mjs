import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync } from 'node:zlib';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acceptsBrotli, acceptsGzip, staticAsset } from '../apps/api/src/static-assets.mjs';

test('negocia br y gzip respetando pesos q=0', () => {
  assert.equal(acceptsBrotli('gzip, deflate, br'), true);
  assert.equal(acceptsBrotli('br;q=0, gzip;q=1'), false);
  assert.equal(acceptsBrotli('gzip, deflate'), false);
  assert.equal(acceptsGzip('gzip;q=0.8, br;q=1'), true);
  assert.equal(acceptsGzip('gzip;q=0'), false);

  const started = performance.now();
  const hostile = `br;q=0.${'1'.repeat(10000)}x`;
  assert.equal(acceptsBrotli(hostile), false);
  assert.equal(acceptsGzip(hostile), false);
  assert.ok(performance.now() - started < 25, 'Accept-Encoding parsing must be linear time');
});

test('genera Brotli, Gzip e inyecta precarga del hero solo en portada /', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-assets-'));
  try {
    const htmlPath = join(dir, 'index.html');
    writeFileSync(
      htmlPath,
      '<!doctype html><html><head><meta property="og:url" content="/" /><meta property="og:image" content="/og-preview.jpg?v=4" /></head><body><div id="root"></div></body></html>'.replace(
        '</head>',
        '\n  </head>',
      ),
    );
    const home = staticAsset(htmlPath, 'https://alivia-peru.com', true);
    const inner = staticAsset(htmlPath, 'https://alivia-peru.com', false);

    assert.ok(home.brotli && home.gzip);
    assert.notEqual(home.brotliEtag, home.gzipEtag);
    assert.notEqual(home.etag, inner.etag);

    const homeHtml = brotliDecompressSync(home.brotli).toString('utf8');
    const innerHtml = gunzipSync(inner.gzip).toString('utf8');
    assert.match(homeHtml, /imagesrcset="\/brand\/alivia-landing-hero-640\.webp 640w/);
    assert.match(homeHtml, /fetchpriority="high"/);
    assert.doesNotMatch(innerHtml, /alivia-landing-hero-640\.webp/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sirve variantes del build y regenera las que no correspondan al contenido', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alivia-encoded-'));
  const body = Buffer.from('body{color:inherit}'.repeat(200));
  const gzip = gzipSync(body, { level: 1 });
  const brotli = brotliCompressSync(body);
  try {
    const built = join(dir, 'app.css');
    writeFileSync(built, body);
    writeFileSync(built + '.br', brotli);
    writeFileSync(built + '.gz', gzip);
    const complete = staticAsset(built);
    assert.deepEqual(complete.brotli, brotli);
    assert.deepEqual(complete.gzip, gzip);
    assert.equal(staticAsset(built), complete);
    const other = join(dir, 'old.css');
    writeFileSync(other, body);
    writeFileSync(other + '.br', brotliCompressSync('old'));
    writeFileSync(other + '.gz', Buffer.alloc(0));
    const replacement = staticAsset(other);
    assert.deepEqual(brotliDecompressSync(replacement.brotli), body);
    assert.deepEqual(gunzipSync(replacement.gzip), body);
    assert.equal(replacement.etag, complete.etag);
    const standalone = join(dir, 'other.css');
    writeFileSync(standalone, body);
    assert.deepEqual(staticAsset(standalone), replacement);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('browserAssets omite precarga hero con Save-Data y desactiva caché CDN en el Service Worker', async () => {
  const { browserAssets } = await import('../apps/api/src/browser/assets.ts');
  const dir = mkdtempSync(join(tmpdir(), 'alivia-browser-assets-'));
  try {
    const html =
      '<!doctype html><html><head><meta property="og:url" content="/" /></head><body><div id="root"></div></body></html>'.replace(
        '</head>',
        '\n  </head>',
      );
    writeFileSync(join(dir, 'index.html'), html);
    writeFileSync(join(dir, 'Home.html'), html);
    writeFileSync(join(dir, 'og-preview.jpg'), Buffer.from([255, 216, 255, 217]));
    writeFileSync(
      join(dir, 'alivia-offline-worker.js'),
      'self.addEventListener("fetch", () => {});',
    );

    const handler = browserAssets(dir, 'https://alivia-peru.com');
    function call(url, headers = {}) {
      const resHeaders = {};
      let status = 200;
      let payload;
      const reply = {
        type(value) {
          resHeaders['content-type'] = value;
          return reply;
        },
        header(name, value) {
          resHeaders[name.toLowerCase()] = value;
          return reply;
        },
        code(value) {
          status = value;
          return reply;
        },
        send(value) {
          payload = value;
          return reply;
        },
      };
      handler({ method: 'GET', url, protocol: 'https', headers }, reply);
      return { status, headers: resHeaders, payload };
    }

    const normalHome = call('/');
    assert.equal(normalHome.status, 200);
    assert.match(normalHome.payload.toString('utf8'), /alivia-landing-hero-640\.webp/);
    assert.equal(normalHome.headers.vary, 'Accept-Encoding, Save-Data');
    assert.equal(normalHome.headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(normalHome.headers['cross-origin-resource-policy'], 'same-origin');

    const saveDataHome = call('/', { 'save-data': 'on' });
    assert.equal(saveDataHome.status, 200);
    assert.doesNotMatch(saveDataHome.payload.toString('utf8'), /alivia-landing-hero-640\.webp/);
    assert.equal(saveDataHome.headers.vary, 'Accept-Encoding, Save-Data');

    const ogImage = call('/og-preview.jpg');
    assert.equal(ogImage.status, 200);
    assert.equal(ogImage.headers['cross-origin-resource-policy'], 'cross-origin');

    const sw = call('/alivia-offline-worker.js');
    assert.equal(sw.status, 200);
    assert.equal(sw.headers['cache-control'], 'no-cache, max-age=0, must-revalidate');
    assert.equal(sw.headers['cdn-cache-control'], 'no-store');
    assert.equal(sw.headers['cross-origin-resource-policy'], 'same-origin');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
