import { existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { etagMatches } from '../infra/read-cache.ts';
// @ts-expect-error Both deployments share static asset compression and ETags.
import { acceptsBrotli, acceptsGzip, staticAsset } from '../static-assets.mjs';

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const route =
  /^\/(?:$|(?:login|acceso-denegado|registro|invitacion|configuracion|rastrear|movimientos|transacciones|cuenta|comuna|ong|brigada|admin)(?:\/|$))/;
const asset =
  /^(?:assets\/[a-zA-Z0-9_+.-]+|brand\/alivia-(?:horizontal|vertical|mark|landing-hero(?:-(?:640|960))?)\.webp|favicon\.(?:svg|png|ico)|icon-(?:192|512)\.png|og-preview\.jpg|manifest\.webmanifest|alivia-offline-worker\.js|alivia-sin-conexion\.html)$/;

export function browserAssets(directory: string, origin: string) {
  if (!existsSync(join(directory, 'index.html')))
    throw new Error('Compila la web con npm run build.');
  const entry = (name: string) => (existsSync(join(directory, name)) ? name : 'index.html');
  const home = entry('Home.html');
  const login = entry('Login.html');
  const tracking = entry('PublicTracking.html');
  const movements = entry('PublicTransactions.html');
  const appShell = entry('App.html');
  const tileOrigin = new URL(process.env.MAP_TILE_URL ?? 'https://tile.openstreetmap.org/').origin;
  const isHttpsOrigin = new URL(origin).protocol === 'https:';
  return (req: FastifyRequest, reply: FastifyReply) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const path = req.url.split('?')[0];
      const page =
        route.test(path) && !/^\/(?:admin\/emergencias|ong\/propuestas)(?:\/|$)/.test(path);
      const relative = !page
        ? path.slice(1)
        : path === '/'
          ? home
          : path === '/login'
            ? login
            : /^\/rastrear(?:\/|$)/.test(path)
              ? tracking
              : path === '/movimientos' || path === '/transacciones'
                ? movements
                : appShell;
      const file = join(directory, relative);
      const type = mime[extname(relative)];
      if (
        (page || asset.test(relative)) &&
        type &&
        statSync(file, { throwIfNoEntry: false })?.isFile()
      ) {
        const isHome = page && path === '/';
        const saveData =
          typeof req.headers['save-data'] === 'string' &&
          req.headers['save-data'].trim().toLowerCase() === 'on';
        const { body, brotli, gzip, etag, brotliEtag, gzipEtag } = staticAsset(
          file,
          origin,
          isHome && !saveData,
        );
        const encodingHeader =
          typeof req.headers['accept-encoding'] === 'string' ? req.headers['accept-encoding'] : '';
        const useBrotli = Boolean(brotli && acceptsBrotli(encodingHeader));
        const useGzip = !useBrotli && Boolean(gzip && acceptsGzip(encodingHeader));
        const activeEtag = useBrotli ? brotliEtag : useGzip ? gzipEtag : etag;
        reply
          .type(type)
          .header('ETag', activeEtag)
          .header('Vary', isHome ? 'Accept-Encoding, Save-Data' : 'Accept-Encoding')
          .header('X-Frame-Options', 'DENY')
          .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)')
          .header(
            'Cross-Origin-Resource-Policy',
            relative === 'og-preview.jpg' ? 'cross-origin' : 'same-origin',
          )
          .header(
            'Cache-Control',
            relative.startsWith('assets/')
              ? 'public, max-age=31536000, immutable'
              : relative.startsWith('brand/')
                ? 'public, max-age=604800, stale-while-revalidate=86400'
                : relative === 'og-preview.jpg'
                  ? 'public, max-age=86400'
                  : relative === 'alivia-offline-worker.js'
                    ? 'no-cache, max-age=0, must-revalidate'
                    : 'no-cache',
          );
        if (relative === 'alivia-offline-worker.js') reply.header('CDN-Cache-Control', 'no-store');
        if (isHttpsOrigin || req.protocol === 'https')
          reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        if (type.startsWith('text/html')) {
          reply
            .header('Cross-Origin-Opener-Policy', 'same-origin')
            .header(
              'Content-Security-Policy',
              `default-src 'self'; img-src 'self' data: blob: ${tileOrigin}; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; form-action 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`,
            );
        }
        if (etagMatches(req.headers['if-none-match'], activeEtag)) return reply.code(304).send();
        if (useBrotli) return reply.header('Content-Encoding', 'br').send(brotli);
        if (useGzip) return reply.header('Content-Encoding', 'gzip').send(gzip);
        return reply.send(body);
      }
    }
    return reply.code(404).send({ error: 'Recurso no disponible.', code: 'HTTP_404' });
  };
}
