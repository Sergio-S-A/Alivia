const cache = new Map(),
  pending = new Map();
const maxBytes = 8 * 1024 * 1024,
  maxEntries = 32,
  lifetime = 15 * 60000;
let cacheBytes = 0;
export const validRoutePoint = (point) =>
  Array.isArray(point) &&
  point.length === 2 &&
  point.every(Number.isFinite) &&
  Math.abs(point[0]) <= 90 &&
  Math.abs(point[1]) <= 180;

export function routingServiceUrl(value = process.env.RETO21_ROUTING_URL) {
  if (!value) return null;
  const url = new URL(value);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'RETO21_ROUTING_URL debe ser una URL HTTP o HTTPS del servicio OSRM, sin credenciales ni parámetros.',
    );
  return url.href.replace(/\/$/, '');
}
const keyFor = (url, origin, destination) => JSON.stringify([url, origin, destination]);
export function cachedRoadRoute(origin, destination, url = routingServiceUrl()) {
  if (!url || !validRoutePoint(origin) || !validRoutePoint(destination)) return undefined;
  const key = keyFor(url, origin, destination),
    entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expires <= Date.now()) {
    cache.delete(key);
    cacheBytes -= entry.bytes;
    return undefined;
  }
  cache.delete(key);
  cache.set(key, entry);
  return structuredClone(entry.route);
}
export async function calculateRoadRoute(
  origin,
  destination,
  { url = routingServiceUrl(), timeout = 8000 } = {},
) {
  if (!url) throw new Error('El cálculo vial no está configurado en esta instalación.');
  if (!validRoutePoint(origin) || !validRoutePoint(destination))
    throw new Error('Origen o destino sin coordenadas válidas.');
  const cached = cachedRoadRoute(origin, destination, url);
  if (cached) return cached;
  const key = keyFor(url, origin, destination);
  if (pending.has(key)) return structuredClone(await pending.get(key));
  if (pending.size >= 8) throw new Error('El servicio vial está ocupado. Intenta nuevamente.');
  const operation = (async () => {
    const coordinates = [origin, destination].map((point) => `${point[1]},${point[0]}`).join(';');
    const response = await fetch(
      `${url}/${coordinates}?overview=full&geometries=geojson&steps=true`,
      { signal: AbortSignal.timeout(timeout), redirect: 'error' },
    );
    if (
      (!response.ok && response.status !== 400) ||
      Number(response.headers.get('content-length') ?? 0) > 4 * 1024 * 1024
    )
      throw new Error('Respuesta vial no disponible.');
    const reader = response.body.getReader(),
      chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 4 * 1024 * 1024) throw new Error('Respuesta vial demasiado grande.');
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const metadata = {
      source: 'OSRM · cálculo vial de referencia',
      capturedAt: new Date().toISOString(),
      origin: [...origin],
      destination: [...destination],
      nodeIds: [],
      edgeIds: [],
    };
    let route;
    if (body.code === 'NoRoute' || body.code === 'NoSegment')
      route = {
        ...metadata,
        available: false,
        points: [],
        reason: 'No se encontró un recorrido por vías entre estos puntos.',
      };
    else {
      const result = body.routes?.[0],
        coordinates = result?.geometry?.coordinates;
      if (
        body.code !== 'Ok' ||
        result?.geometry?.type !== 'LineString' ||
        !Array.isArray(coordinates) ||
        coordinates.length < 2 ||
        coordinates.length > 20000 ||
        !Number.isFinite(result.distance) ||
        result.distance < 0 ||
        !Number.isFinite(result.duration) ||
        result.duration < 0
      )
        throw new Error('Geometría vial inválida.');
      const points = coordinates.map((point) => [point[1], point[0]]);
      if (!points.every(validRoutePoint)) throw new Error('Coordenadas viales inválidas.');
      const steps = (result.legs ?? [])
        .flatMap((leg) => leg.steps ?? [])
        .slice(0, 150)
        .map((step) => ({
          name: String(step.name ?? '').slice(0, 180),
          distance: Number(step.distance),
          duration: Number(step.duration),
          type: String(step.maneuver?.type ?? ''),
          modifier: String(step.maneuver?.modifier ?? ''),
        }))
        .filter(
          (step) =>
            Number.isFinite(step.distance) &&
            step.distance >= 0 &&
            Number.isFinite(step.duration) &&
            step.duration >= 0,
        );
      route = {
        ...metadata,
        available: true,
        points,
        distance: result.distance,
        duration: result.duration,
        steps,
        kind: 'normal',
        dataVersion:
          typeof body.data_version === 'string' ? body.data_version.slice(0, 100) : undefined,
      };
    }
    const size = Buffer.byteLength(JSON.stringify(route));
    if (size <= maxBytes) {
      while (cache.size && (cache.size >= maxEntries || cacheBytes + size > maxBytes)) {
        const first = cache.keys().next().value;
        cacheBytes -= cache.get(first).bytes;
        cache.delete(first);
      }
      cache.set(key, {
        route,
        bytes: size,
        expires: Date.now() + (route.available ? lifetime : 60000),
      });
      cacheBytes += size;
    }
    return route;
  })();
  pending.set(key, operation);
  try {
    return structuredClone(await operation);
  } finally {
    pending.delete(key);
  }
}
