import { isIP } from 'node:net';

const truthyProxy = new Set(['1', 'true', 'yes', 'cloudflare', 'render']);
const falsyProxy = new Set(['0', 'false', 'no', 'off']);

export function shouldTrustProxy(env = process.env) {
  const configured = env.TRUST_PROXY?.trim().toLowerCase();
  if (configured) {
    if (truthyProxy.has(configured)) return true;
    if (falsyProxy.has(configured)) return false;
  }
  return Boolean(env.RENDER || env.RENDER_EXTERNAL_URL);
}

export function normalizeIp(value) {
  if (typeof value !== 'string') return null;
  let candidate = value.trim();
  if (!candidate) return null;
  if (candidate.startsWith('[') && candidate.endsWith(']')) candidate = candidate.slice(1, -1);
  if (candidate.startsWith('::ffff:')) {
    const mapped = candidate.slice(7);
    if (isIP(mapped) === 4) candidate = mapped;
  }
  return isIP(candidate) ? candidate : null;
}

function headerValue(headers, name) {
  const raw = headers?.[name];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : '';
}

export function clientIp(req, { trustProxy = shouldTrustProxy() } = {}) {
  if (trustProxy) {
    const cloudflare = normalizeIp(headerValue(req?.headers, 'cf-connecting-ip'));
    if (cloudflare) return cloudflare;
    const forwarded = headerValue(req?.headers, 'x-forwarded-for');
    if (forwarded) {
      for (const part of forwarded.split(',')) {
        const ip = normalizeIp(part);
        if (ip) return ip;
      }
    }
  }
  return normalizeIp(req?.socket?.remoteAddress) ?? req?.socket?.remoteAddress ?? 'unknown';
}
