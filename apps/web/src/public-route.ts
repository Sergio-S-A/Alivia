export function trackingCodeFor(path: string) {
  if (path === '/rastrear') return '';
  const match = path.match(/^\/rastrear\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export const isPublicTransparencyPath = (path: string) =>
  path === '/movimientos' || path === '/transacciones' || trackingCodeFor(path) !== null;
