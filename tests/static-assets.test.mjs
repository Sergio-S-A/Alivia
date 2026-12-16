import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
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
