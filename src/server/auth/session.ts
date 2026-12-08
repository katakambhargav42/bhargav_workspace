import crypto from 'node:crypto';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { isAuthConfigured, parseEnv } from '@/lib/env';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import { getClientIp, validateRequestOrigin } from '@/server/security/origin';
import { evaluateOwnerAllowlist } from './allowlist';
import { buildAuthOptions } from './options';

export interface AuthenticatedOwner {
  userId: string;
  email: string;
  name: string | null;
  image: string | null;
  googleSub: string | null;
  authTime: number;
  sessionGeneration: number;
  jti: string;
}

export async function getWorkspaceSession(): Promise<AuthenticatedOwner | null> {
  const env = parseEnv();
  const authStatus = isAuthConfigured(env);
  if (!authStatus.configured) {
    return null;
  }

  let session;
  try {
    session = await getServerSession(buildAuthOptions());
  } catch {
    return null;
  }
  if (!session?.user?.id || !session.user.email || !session.user.jti) {
    return null;
  }

  const check = evaluateOwnerAllowlist({
    email: session.user.email,
    emailVerified: true,
    sub: session.user.googleSub,
    adminEmail: env.ADMIN_EMAIL,
    adminSub: env.ADMIN_GOOGLE_SUB,
  });

  if (!check.allowed) {
    return null;
  }

  if (isDatabaseAvailable()) {
    try {
      const db = getDbClient();
      const revoked = await db.queryOne<{ jti: string }>(
        'SELECT jti FROM session_revocations WHERE jti = ?',
        [session.user.jti],
      );
      if (revoked) return null;

      const userRow = await db.queryOne<{ session_generation: number }>(
        'SELECT session_generation FROM users WHERE id = ?',
        [session.user.id],
      );
      if (!userRow || session.user.sessionGeneration < userRow.session_generation) {
        return null;
      }
    } catch {
      return null;
    }
  }

  return {
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name ?? null,
    image: session.user.image ?? null,
    googleSub: session.user.googleSub,
    authTime: session.user.authTime,
    sessionGeneration: session.user.sessionGeneration,
    jti: session.user.jti,
  };
}

/**
 * Server Component & Server Action guard — always verifies server-side session & allowlist.
 */
export async function requireAuth(): Promise<AuthenticatedOwner> {
  const owner = await getWorkspaceSession();
  if (!owner) {
    redirect('/login');
  }
  return owner;
}

/**
 * Route Handler guard — verifies server-side session, allowlist, and CSRF origin on mutations.
 */
export async function requireApiAuth(request: Request): Promise<AuthenticatedOwner> {
  const originCheck = validateRequestOrigin(request);
  if (!originCheck.ok) {
    await recordAuditEvent({
      action: 'security.origin_rejected',
      targetType: 'api',
      status: 'rejected',
      ip: getClientIp(request),
      userAgent: request.headers.get('user-agent'),
      error: originCheck.reason,
    });
    throw new HttpError(403, 'FORBIDDEN_ORIGIN', originCheck.reason ?? 'Invalid request origin.');
  }

  const owner = await getWorkspaceSession();
  if (!owner) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authentication is required for this resource.');
  }

  return owner;
}

/**
 * Enforces recent authentication for high-sensitivity mutations (permanent delete,
 * session revocation, publishing, PR merge, settings mutation).
 */
export function assertRecentAuth(owner: AuthenticatedOwner): void {
  const env = parseEnv();
  const ageSeconds = Math.floor(Date.now() / 1000) - owner.authTime;
  if (!owner.authTime || ageSeconds > env.RECENT_AUTH_MAX_AGE_SECONDS) {
    throw new HttpError(
      403,
      'RECENT_AUTH_REQUIRED',
      'Please re-authenticate with Google to confirm this sensitive action.',
    );
  }
}

export async function revokeSingleSession(userId: string, jti: string, reason: string): Promise<void> {
  const db = getDbClient();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await db.execute(
    `INSERT OR IGNORE INTO session_revocations (jti, user_id, reason, revoked_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [jti, userId, reason, now, expiresAt],
  );
  await recordAuditEvent({
    userId,
    action: 'auth.session_revoked',
    targetType: 'session',
    targetId: jti,
    status: 'succeeded',
    metadata: { reason },
  });
}

export async function revokeAllOwnerSessions(userId: string, currentJti?: string): Promise<number> {
  const db = getDbClient();
  const now = new Date().toISOString();
  await db.execute(
    'UPDATE users SET session_generation = session_generation + 1, updated_at = ? WHERE id = ?',
    [now, userId],
  );
  if (currentJti) {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await db.execute(
      `INSERT OR IGNORE INTO session_revocations (jti, user_id, reason, revoked_at, expires_at)
       VALUES (?, ?, 'revoke_all', ?, ?)`,
      [currentJti, userId, now, expiresAt],
    );
  }
  const updated = await db.queryOne<{ session_generation: number }>(
    'SELECT session_generation FROM users WHERE id = ?',
    [userId],
  );
  await recordAuditEvent({
    userId,
    action: 'auth.revoke_all_sessions',
    targetType: 'user',
    targetId: userId,
    status: 'succeeded',
    metadata: { newGeneration: updated?.session_generation ?? null, id: crypto.randomUUID() },
  });
  return updated?.session_generation ?? 1;
}
