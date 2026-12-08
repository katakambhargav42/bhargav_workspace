import { z } from 'zod';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  DEFAULT_STORAGE_QUOTA_BYTES,
  RECENT_AUTH_MAX_AGE_SECONDS,
} from './constants';

const optionalNonEmpty = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().min(1).optional(),
);

const positiveIntWithDefault = (fallback: number) =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === '') return fallback;
    const parsed = Number(v);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  }, z.number().int().positive());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  VERCEL_ENV: z.string().optional(),
  APP_URL: optionalNonEmpty,
  NEXTAUTH_URL: optionalNonEmpty,
  VERCEL_URL: optionalNonEmpty,

  AUTH_SECRET: optionalNonEmpty,
  NEXTAUTH_SECRET: optionalNonEmpty,
  AUTH_GOOGLE_ID: optionalNonEmpty,
  AUTH_GOOGLE_SECRET: optionalNonEmpty,
  ADMIN_EMAIL: optionalNonEmpty,
  ADMIN_GOOGLE_SUB: optionalNonEmpty,

  CLOUDFLARE_ACCOUNT_ID: optionalNonEmpty,
  CLOUDFLARE_D1_DATABASE_ID: optionalNonEmpty,
  CLOUDFLARE_D1_API_TOKEN: optionalNonEmpty,
  CLOUDFLARE_D1_WORKER_URL: optionalNonEmpty,
  CLOUDFLARE_D1_WORKER_TOKEN: optionalNonEmpty,
  ALLOW_LOCAL_SQLITE: z.enum(['true', 'false']).optional(),
  LOCAL_SQLITE_PATH: optionalNonEmpty,

  R2_ACCOUNT_ID: optionalNonEmpty,
  R2_PRIVATE_BUCKET: optionalNonEmpty,
  R2_PRIVATE_ACCESS_KEY_ID: optionalNonEmpty,
  R2_PRIVATE_SECRET_ACCESS_KEY: optionalNonEmpty,
  R2_PUBLIC_BUCKET: optionalNonEmpty,
  R2_PUBLIC_ACCESS_KEY_ID: optionalNonEmpty,
  R2_PUBLIC_SECRET_ACCESS_KEY: optionalNonEmpty,

  GITHUB_APP_ID: optionalNonEmpty,
  GITHUB_APP_INSTALLATION_ID: optionalNonEmpty,
  GITHUB_APP_PRIVATE_KEY_BASE64: optionalNonEmpty,

  VERCEL_API_TOKEN: optionalNonEmpty,
  VERCEL_TEAM_ID: optionalNonEmpty,
  VERCEL_ALLOWED_PROJECT_IDS: optionalNonEmpty,
  VERCEL_ALLOW_REDEPLOY: z.enum(['true', 'false']).optional(),

  STORAGE_QUOTA_BYTES: positiveIntWithDefault(DEFAULT_STORAGE_QUOTA_BYTES),
  MAX_UPLOAD_BYTES: positiveIntWithDefault(DEFAULT_MAX_UPLOAD_BYTES),
  RECENT_AUTH_MAX_AGE_SECONDS: positiveIntWithDefault(RECENT_AUTH_MAX_AGE_SECONDS),

  // Strictly for isolated Vitest / Playwright tests only; ignored in production builds.
  ENABLE_TEST_AUTH_HARNESS: z.enum(['true', 'false']).optional(),
});

export type ParsedEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): ParsedEnv {
  return envSchema.parse(raw);
}

export function getAppOrigin(env: ParsedEnv = parseEnv()): string {
  const candidate = env.APP_URL ?? env.NEXTAUTH_URL;
  if (candidate) {
    try {
      return new URL(candidate).origin;
    } catch {
      return 'http://localhost:3000';
    }
  }
  if (env.VERCEL_URL) {
    return `https://${env.VERCEL_URL}`;
  }
  return 'http://localhost:3000';
}

export function getAuthSecret(env: ParsedEnv = parseEnv()): string | null {
  return env.AUTH_SECRET ?? env.NEXTAUTH_SECRET ?? null;
}

export function isAuthConfigured(env: ParsedEnv = parseEnv()): {
  configured: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!getAuthSecret(env)) missing.push('AUTH_SECRET');
  if (!env.AUTH_GOOGLE_ID) missing.push('AUTH_GOOGLE_ID');
  if (!env.AUTH_GOOGLE_SECRET) missing.push('AUTH_GOOGLE_SECRET');
  if (!env.ADMIN_EMAIL) missing.push('ADMIN_EMAIL');
  return {
    configured: missing.length === 0,
    missing,
  };
}

export function isD1RestConfigured(env: ParsedEnv = parseEnv()): boolean {
  return Boolean(
    env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_D1_DATABASE_ID && env.CLOUDFLARE_D1_API_TOKEN,
  );
}

export function isD1WorkerConfigured(env: ParsedEnv = parseEnv()): boolean {
  return Boolean(env.CLOUDFLARE_D1_WORKER_URL && env.CLOUDFLARE_D1_WORKER_TOKEN);
}

export function isLocalSqliteAllowed(env: ParsedEnv = parseEnv()): boolean {
  const isProdDeployment = env.VERCEL_ENV === 'production' || (env.NODE_ENV === 'production' && env.ALLOW_LOCAL_SQLITE !== 'true');
  if (isProdDeployment) return false;
  return env.ALLOW_LOCAL_SQLITE === 'true' || env.NODE_ENV === 'test';
}

export function isR2PrivateConfigured(env: ParsedEnv = parseEnv()): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_PRIVATE_BUCKET &&
      env.R2_PRIVATE_ACCESS_KEY_ID &&
      env.R2_PRIVATE_SECRET_ACCESS_KEY,
  );
}

export function isR2PublicConfigured(env: ParsedEnv = parseEnv()): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_PUBLIC_BUCKET &&
      env.R2_PUBLIC_ACCESS_KEY_ID &&
      env.R2_PUBLIC_SECRET_ACCESS_KEY,
  );
}

export function isGitHubConfigured(env: ParsedEnv = parseEnv()): boolean {
  return Boolean(
    env.GITHUB_APP_ID && env.GITHUB_APP_INSTALLATION_ID && env.GITHUB_APP_PRIVATE_KEY_BASE64,
  );
}

export function isVercelConfigured(env: ParsedEnv = parseEnv()): boolean {
  return Boolean(env.VERCEL_API_TOKEN && env.VERCEL_ALLOWED_PROJECT_IDS);
}

export function getAllowedVercelProjectIds(env: ParsedEnv = parseEnv()): string[] {
  if (!env.VERCEL_ALLOWED_PROJECT_IDS) return [];
  return env.VERCEL_ALLOWED_PROJECT_IDS.split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

export function isTestAuthHarnessEnabled(env: ParsedEnv = parseEnv()): boolean {
  // Never permit test harness in Vercel or production builds.
  if (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview') return false;
  if (env.NODE_ENV === 'production') return false;
  return env.NODE_ENV === 'test' && env.ENABLE_TEST_AUTH_HARNESS === 'true';
}
