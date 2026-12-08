import { describe, expect, it } from 'vitest';
import {
  getAllowedVercelProjectIds,
  getAppOrigin,
  isAuthConfigured,
  isD1RestConfigured,
  isTestAuthHarnessEnabled,
  parseEnv,
} from '@/lib/env';
import { evaluateOwnerAllowlist } from '@/server/auth/allowlist';

describe('evaluateOwnerAllowlist', () => {
  it('fails closed when ADMIN_EMAIL is missing', () => {
    const res = evaluateOwnerAllowlist({
      email: 'bhargav@example.com',
      emailVerified: true,
      sub: 'sub-1',
      adminEmail: undefined,
    });
    expect(res).toEqual({ allowed: false, reason: 'ADMIN_EMAIL_UNCONFIGURED' });
  });

  it('rejects unverified Google email', () => {
    const res = evaluateOwnerAllowlist({
      email: 'bhargav@example.com',
      emailVerified: false,
      sub: 'sub-1',
      adminEmail: 'bhargav@example.com',
    });
    expect(res).toEqual({ allowed: false, reason: 'EMAIL_NOT_VERIFIED' });
  });

  it('rejects different email addresses', () => {
    const res = evaluateOwnerAllowlist({
      email: 'attacker@example.com',
      emailVerified: true,
      sub: 'sub-1',
      adminEmail: 'bhargav@example.com',
    });
    expect(res).toEqual({ allowed: false, reason: 'EMAIL_MISMATCH' });
  });

  it('enforces ADMIN_GOOGLE_SUB when configured', () => {
    const mismatch = evaluateOwnerAllowlist({
      email: 'bhargav@example.com',
      emailVerified: true,
      sub: 'wrong-sub',
      adminEmail: 'bhargav@example.com',
      adminSub: 'expected-sub',
    });
    expect(mismatch).toEqual({ allowed: false, reason: 'SUBJECT_MISMATCH' });

    const match = evaluateOwnerAllowlist({
      email: 'BHARGAV@example.com',
      emailVerified: true,
      sub: 'expected-sub',
      adminEmail: 'bhargav@example.com',
      adminSub: 'expected-sub',
    });
    expect(match).toEqual({ allowed: true });
  });
});

describe('environment validation', () => {
  it('never enables test auth harness in production or preview', () => {
    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      ENABLE_TEST_AUTH_HARNESS: 'true',
    });
    expect(isTestAuthHarnessEnabled(prodEnv)).toBe(false);

    const previewEnv = parseEnv({
      NODE_ENV: 'test',
      VERCEL_ENV: 'preview',
      ENABLE_TEST_AUTH_HARNESS: 'true',
    });
    expect(isTestAuthHarnessEnabled(previewEnv)).toBe(false);
  });

  it('reports missing auth config honestly', () => {
    const env = parseEnv({ NODE_ENV: 'test' });
    const status = isAuthConfigured(env);
    expect(status.configured).toBe(false);
    expect(status.missing).toContain('ADMIN_EMAIL');
    expect(status.missing).toContain('AUTH_SECRET');
  });

  it('parses app origin, vercel allowlist, and D1 flags', () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      APP_URL: 'https://bhargav-workspace.vercel.app/dashboard',
      VERCEL_ALLOWED_PROJECT_IDS: 'prj_1, prj_2 , ',
      CLOUDFLARE_ACCOUNT_ID: 'acc_1',
      CLOUDFLARE_D1_DATABASE_ID: 'db_1',
      CLOUDFLARE_D1_API_TOKEN: 'tok_1',
    });
    expect(getAppOrigin(env)).toBe('https://bhargav-workspace.vercel.app');
    expect(getAllowedVercelProjectIds(env)).toEqual(['prj_1', 'prj_2']);
    expect(isD1RestConfigured(env)).toBe(true);
  });
});
