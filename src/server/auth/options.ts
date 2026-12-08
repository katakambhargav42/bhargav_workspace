import crypto from 'node:crypto';
import type { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import CredentialsProvider from 'next-auth/providers/credentials';
import {
  getAuthSecret,
  isAuthConfigured,
  isTestAuthHarnessEnabled,
  parseEnv,
} from '@/lib/env';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { recordAuditEvent } from '@/server/security/audit';
import { evaluateOwnerAllowlist } from './allowlist';

interface DbUserRow {
  id: string;
  email: string;
  google_sub: string | null;
  name: string | null;
  avatar_url: string | null;
  session_generation: number;
}

async function upsertAuthorizedUser(params: {
  email: string;
  googleSub: string | null;
  name: string | null;
  avatarUrl: string | null;
}): Promise<DbUserRow> {
  if (!isDatabaseAvailable()) {
    return {
      id: 'owner-primary',
      email: params.email.toLowerCase(),
      google_sub: params.googleSub,
      name: params.name,
      avatar_url: params.avatarUrl,
      session_generation: 1,
    };
  }

  const db = getDbClient();
  const normalizedEmail = params.email.toLowerCase();
  const existing = await db.queryOne<DbUserRow>(
    'SELECT id, email, google_sub, name, avatar_url, session_generation FROM users WHERE email = ?',
    [normalizedEmail],
  );
  const now = new Date().toISOString();

  if (existing) {
    await db.execute(
      `UPDATE users
       SET google_sub = COALESCE(google_sub, ?),
           name = COALESCE(?, name),
           avatar_url = COALESCE(?, avatar_url),
           last_login_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [params.googleSub, params.name, params.avatarUrl, now, now, existing.id],
    );
    return {
      ...existing,
      google_sub: existing.google_sub ?? params.googleSub,
      name: params.name ?? existing.name,
      avatar_url: params.avatarUrl ?? existing.avatar_url,
    };
  }

  const env = parseEnv();
  const id = crypto.randomUUID();
  await db.execute(
    `INSERT INTO users (
      id, email, google_sub, name, avatar_url, session_generation,
      storage_quota_bytes, max_upload_bytes, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    [
      id,
      normalizedEmail,
      params.googleSub,
      params.name,
      params.avatarUrl,
      env.STORAGE_QUOTA_BYTES,
      env.MAX_UPLOAD_BYTES,
      now,
      now,
      now,
    ],
  );

  return {
    id,
    email: normalizedEmail,
    google_sub: params.googleSub,
    name: params.name,
    avatar_url: params.avatarUrl,
    session_generation: 1,
  };
}

async function isTokenRevoked(userId: string, jti: string, generation: number): Promise<boolean> {
  if (!isDatabaseAvailable()) return false;
  try {
    const db = getDbClient();
    const revoked = await db.queryOne<{ jti: string }>(
      'SELECT jti FROM session_revocations WHERE jti = ?',
      [jti],
    );
    if (revoked) return true;

    const userRow = await db.queryOne<{ session_generation: number }>(
      'SELECT session_generation FROM users WHERE id = ?',
      [userId],
    );
    if (!userRow) return true;
    return generation < userRow.session_generation;
  } catch {
    return true;
  }
}

export function buildAuthOptions(): NextAuthOptions {
  const env = parseEnv();
  const secret = getAuthSecret(env) ?? undefined;
  const authReady = isAuthConfigured(env);

  const providers: NextAuthOptions['providers'] = [];

  if (env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET) {
    providers.push(
      GoogleProvider({
        clientId: env.AUTH_GOOGLE_ID,
        clientSecret: env.AUTH_GOOGLE_SECRET,
        checks: ['pkce', 'state'],
        authorization: {
          params: {
            prompt: 'select_account',
            scope: 'openid email profile',
          },
        },
      }),
    );
  }

  // Strictly isolated test-only provider for Playwright/Vitest against local test SQLite.
  // Never registered in production or preview builds.
  if (isTestAuthHarnessEnabled(env)) {
    providers.push(
      CredentialsProvider({
        id: 'test-owner',
        name: 'Playwright Test Owner',
        credentials: {
          email: { label: 'Email', type: 'email' },
        },
        async authorize(credentials) {
          const email = credentials?.email?.trim().toLowerCase();
          const check = evaluateOwnerAllowlist({
            email,
            emailVerified: true,
            sub: env.ADMIN_GOOGLE_SUB ?? 'test-google-sub',
            adminEmail: env.ADMIN_EMAIL,
            adminSub: env.ADMIN_GOOGLE_SUB,
          });
          if (!check.allowed || !email) {
            return null;
          }
          return {
            id: env.ADMIN_GOOGLE_SUB ?? 'test-google-sub',
            email,
            name: 'Katakam Bhargav (Test)',
            image: null,
          };
        },
      }),
    );
  }

  return {
    secret,
    session: {
      strategy: 'jwt',
      maxAge: 12 * 60 * 60, // 12 hours
      updateAge: 60 * 60, // 1 hour
    },
    useSecureCookies: env.NODE_ENV === 'production',
    pages: {
      signIn: '/login',
      error: '/login',
    },
    providers,
    callbacks: {
      async signIn({ user, account, profile }) {
        if (!authReady.configured) {
          await recordAuditEvent({
            action: 'auth.signin',
            targetType: 'session',
            status: 'rejected',
            error: 'Authentication configuration incomplete (fail-closed)',
          });
          return '/login?error=ConfigurationMissing';
        }

        const isTestCreds =
          account?.provider === 'test-owner' && isTestAuthHarnessEnabled(env);

        const googleProfile = profile as
          | { email?: string; email_verified?: boolean; sub?: string; picture?: string }
          | undefined;

        const email = googleProfile?.email ?? user.email;
        const emailVerified = isTestCreds ? true : googleProfile?.email_verified === true;
        const subject = isTestCreds
          ? (env.ADMIN_GOOGLE_SUB ?? 'test-google-sub')
          : (googleProfile?.sub ?? account?.providerAccountId ?? user.id);

        const decision = evaluateOwnerAllowlist({
          email,
          emailVerified,
          sub: subject,
          adminEmail: env.ADMIN_EMAIL,
          adminSub: env.ADMIN_GOOGLE_SUB,
        });

        if (!decision.allowed) {
          await recordAuditEvent({
            action: 'auth.signin',
            targetType: 'session',
            targetId: email ?? 'unknown',
            status: 'rejected',
            error: `Sign-in rejected: ${decision.reason}`,
            metadata: { provider: account?.provider ?? 'unknown', reason: decision.reason },
          });
          return '/login?error=AccessDenied';
        }

        // Verify stored user's bound google_sub matches if previously bound in DB
        if (isDatabaseAvailable()) {
          const db = getDbClient();
          const stored = await db.queryOne<{ id: string; google_sub: string | null }>(
            'SELECT id, google_sub FROM users WHERE email = ?',
            [email!.toLowerCase()],
          );
          if (stored?.google_sub && subject && stored.google_sub !== subject) {
            await recordAuditEvent({
              userId: stored.id,
              action: 'auth.signin',
              targetType: 'session',
              status: 'rejected',
              error: 'Google subject identifier mismatch against bound owner record',
            });
            return '/login?error=AccessDenied';
          }
        }

        const dbUser = await upsertAuthorizedUser({
          email: email!,
          googleSub: subject ?? null,
          name: user.name ?? 'Katakam Bhargav',
          avatarUrl: googleProfile?.picture ?? user.image ?? null,
        });

        await recordAuditEvent({
          userId: dbUser.id,
          action: 'auth.signin',
          targetType: 'session',
          targetId: dbUser.id,
          status: 'succeeded',
          metadata: { provider: account?.provider ?? 'google' },
        });

        return true;
      },

      async jwt({ token, user, account, profile }) {
        if (user?.email) {
          const googleProfile = profile as { sub?: string } | undefined;
          const subject =
            googleProfile?.sub ?? account?.providerAccountId ?? env.ADMIN_GOOGLE_SUB ?? null;
          const dbUser = await upsertAuthorizedUser({
            email: user.email,
            googleSub: subject,
            name: user.name ?? null,
            avatarUrl: user.image ?? null,
          });
          token.userId = dbUser.id;
          token.email = dbUser.email;
          token.googleSub = dbUser.google_sub;
          token.sessionGeneration = dbUser.session_generation;
          token.authTime = Math.floor(Date.now() / 1000);
          token.jti = crypto.randomUUID();
          token.revoked = false;
        }

        if (token.userId && token.jti && typeof token.sessionGeneration === 'number') {
          token.revoked = await isTokenRevoked(token.userId, token.jti, token.sessionGeneration);
        }

        return token;
      },

      async session({ session, token }) {
        if (token.revoked || !token.userId || !token.email || !token.jti) {
          session.user = {
            ...session.user,
            id: '',
            email: '',
            googleSub: null,
            authTime: 0,
            sessionGeneration: 0,
            jti: '',
          };
          return session;
        }

        session.user = {
          ...session.user,
          id: token.userId,
          email: token.email,
          googleSub: token.googleSub ?? null,
          authTime: token.authTime ?? 0,
          sessionGeneration: token.sessionGeneration ?? 1,
          jti: token.jti,
        };
        return session;
      },

      async redirect({ url, baseUrl }) {
        if (url.startsWith('/')) return `${baseUrl}${url}`;
        try {
          const parsed = new URL(url);
          if (parsed.origin === baseUrl) return url;
        } catch {
          // fall through
        }
        return `${baseUrl}/dashboard`;
      },
    },
    events: {
      async signOut({ token }) {
        const userId = typeof token?.userId === 'string' ? token.userId : null;
        const jti = typeof token?.jti === 'string' ? token.jti : null;
        if (userId && jti && isDatabaseAvailable()) {
          const db = getDbClient();
          const now = new Date().toISOString();
          const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
          await db.execute(
            `INSERT OR IGNORE INTO session_revocations (jti, user_id, reason, revoked_at, expires_at)
             VALUES (?, ?, ?, ?, ?)`,
            [jti, userId, 'user_signout', now, expiresAt],
          );
        }
        await recordAuditEvent({
          userId,
          action: 'auth.signout',
          targetType: 'session',
          targetId: jti,
          status: 'succeeded',
        });
      },
    },
  };
}
