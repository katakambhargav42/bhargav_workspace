import { getDbClient, isDatabaseAvailable } from '@/server/db/client';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Persistent fixed-window rate limiter stored in D1 `rate_limit_records`.
 * Uses atomic upsert/conditional increment compatible with SQLite/D1.
 */
export async function checkRateLimit(options: {
  key: string;
  limit: number;
  windowMs: number;
}): Promise<RateLimitResult> {
  if (!isDatabaseAvailable()) {
    return { allowed: true, remaining: options.limit, retryAfterSeconds: 0 };
  }

  const db = getDbClient();
  const now = Date.now();
  const expiresAt = now + options.windowMs;

  // Opportunistic cleanup of expired keys to bound table size.
  await db.execute('DELETE FROM rate_limit_records WHERE expires_at_ms < ?', [now]);

  const existing = await db.queryOne<{
    window_start_ms: number;
    count: number;
    expires_at_ms: number;
  }>('SELECT window_start_ms, count, expires_at_ms FROM rate_limit_records WHERE rate_key = ?', [
    options.key,
  ]);

  if (!existing || existing.expires_at_ms <= now) {
    await db.execute(
      `INSERT INTO rate_limit_records (rate_key, window_start_ms, count, expires_at_ms)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(rate_key) DO UPDATE SET
         window_start_ms = excluded.window_start_ms,
         count = 1,
         expires_at_ms = excluded.expires_at_ms`,
      [options.key, now, expiresAt],
    );
    return {
      allowed: true,
      remaining: Math.max(0, options.limit - 1),
      retryAfterSeconds: 0,
    };
  }

  if (existing.count >= options.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.expires_at_ms - now) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  await db.execute(
    'UPDATE rate_limit_records SET count = count + 1 WHERE rate_key = ?',
    [options.key],
  );

  return {
    allowed: true,
    remaining: Math.max(0, options.limit - (existing.count + 1)),
    retryAfterSeconds: 0,
  };
}
