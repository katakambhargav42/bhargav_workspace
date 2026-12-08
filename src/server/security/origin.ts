import { getAppOrigin, parseEnv } from '@/lib/env';

/**
 * Validates that state-changing HTTP requests originate from the trusted application origin.
 * Never blindly trusts X-Forwarded-Host headers without an explicit origin match.
 */
export function validateRequestOrigin(request: Request): { ok: boolean; reason?: string } {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  const env = parseEnv();
  const trustedOrigin = getAppOrigin(env);
  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');
  const secFetchSite = request.headers.get('sec-fetch-site');

  if (originHeader) {
    if (originHeader === trustedOrigin) {
      return { ok: true };
    }
    // Allow local loopback equivalence in development/test (localhost <-> 127.0.0.1)
    if (env.NODE_ENV !== 'production') {
      try {
        const reqUrl = new URL(originHeader);
        const trustedUrl = new URL(trustedOrigin);
        const isLocalPair =
          (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1') &&
          (trustedUrl.hostname === 'localhost' || trustedUrl.hostname === '127.0.0.1') &&
          reqUrl.port === trustedUrl.port;
        if (isLocalPair) return { ok: true };
      } catch {
        return { ok: false, reason: 'Malformed Origin header' };
      }
    }
    return { ok: false, reason: 'Cross-origin mutation rejected' };
  }

  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (refOrigin === trustedOrigin) return { ok: true };
      return { ok: false, reason: 'Cross-origin Referer rejected' };
    } catch {
      return { ok: false, reason: 'Invalid Referer header' };
    }
  }

  if (secFetchSite === 'same-origin') {
    return { ok: true };
  }

  // In unit/integration tests where Request is constructed directly without browser Origin headers,
  // allow only when NODE_ENV === 'test' and no hostile origin was supplied.
  if (env.NODE_ENV === 'test') {
    return { ok: true };
  }

  return { ok: false, reason: 'Missing trusted Origin header for mutation' };
}

export function getClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip');
}
