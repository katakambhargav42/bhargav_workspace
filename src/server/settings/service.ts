import {
  isAuthConfigured,
  isD1RestConfigured,
  isD1WorkerConfigured,
  isGitHubConfigured,
  isLocalSqliteAllowed,
  isR2PrivateConfigured,
  isR2PublicConfigured,
  isVercelConfigured,
  parseEnv,
} from '@/lib/env';
import { DEFAULT_APP_PREFERENCES } from '@/lib/constants';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { getInstallationOctokit } from '@/server/github/client';
import { checkR2Health } from '@/server/r2/client';
import { recordAuditEvent } from '@/server/security/audit';
import { listAllowedVercelDeployments } from '@/server/vercel/service';
import type { IntegrationStatusItem } from '@/types/workspace';

export type AppPreferences = typeof DEFAULT_APP_PREFERENCES;

export async function getAppPreferences(userId: string): Promise<AppPreferences> {
  if (!isDatabaseAvailable()) return DEFAULT_APP_PREFERENCES;
  const db = getDbClient();
  const row = await db.queryOne<{ value_json: string }>(
    `SELECT value_json FROM application_settings WHERE setting_key = 'preferences' AND user_id = ?`,
    [userId],
  );
  if (!row) return DEFAULT_APP_PREFERENCES;
  try {
    return { ...DEFAULT_APP_PREFERENCES, ...(JSON.parse(row.value_json) as Partial<AppPreferences>) };
  } catch {
    return DEFAULT_APP_PREFERENCES;
  }
}

export async function saveAppPreferences(
  userId: string,
  patch: Partial<AppPreferences>,
): Promise<AppPreferences> {
  const current = await getAppPreferences(userId);
  const next = { ...current, ...patch };
  const db = getDbClient();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO application_settings (setting_key, user_id, value_json, updated_at)
     VALUES ('preferences', ?, ?, ?)
     ON CONFLICT(setting_key, user_id) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`,
    [userId, JSON.stringify(next), now],
  );

  await recordAuditEvent({
    userId,
    action: 'settings.preferences_updated',
    targetType: 'settings',
    targetId: 'preferences',
    status: 'succeeded',
  });

  return next;
}

export async function getIntegrationsInventory(runLiveChecks = false): Promise<IntegrationStatusItem[]> {
  const env = parseEnv();
  const now = new Date().toISOString();
  const authCheck = isAuthConfigured(env);

  const d1Configured = isD1RestConfigured(env) || isD1WorkerConfigured(env);
  const localSqlite = isLocalSqliteAllowed(env);

  let d1Connected: boolean | null = null;
  let d1Summary = d1Configured
    ? 'Cloudflare D1 REST API configured.'
    : localSqlite
      ? 'Running on local SQLite development database.'
      : 'Not configured.';

  if (runLiveChecks && isDatabaseAvailable()) {
    const health = await getDbClient().healthCheck();
    d1Connected = health.ok;
    d1Summary = health.ok
      ? `Connected (${health.mode}, ${health.latencyMs} ms)`
      : `Connection failed: ${health.error ?? 'unknown error'}`;
  }

  let r2PrivConnected: boolean | null = null;
  let r2PrivSummary = isR2PrivateConfigured(env)
    ? `Configured for bucket ${env.R2_PRIVATE_BUCKET}`
    : 'Private bucket credentials missing.';
  if (runLiveChecks && isR2PrivateConfigured(env)) {
    const res = await checkR2Health('private');
    r2PrivConnected = res.ok;
    r2PrivSummary = res.ok
      ? `Connected to ${res.bucketName} (${res.latencyMs} ms)`
      : `Failed: ${res.error}`;
  }

  let r2PubConnected: boolean | null = null;
  let r2PubSummary = isR2PublicConfigured(env)
    ? `Configured for bucket ${env.R2_PUBLIC_BUCKET}`
    : 'Publication bucket credentials missing.';
  if (runLiveChecks && isR2PublicConfigured(env)) {
    const res = await checkR2Health('public');
    r2PubConnected = res.ok;
    r2PubSummary = res.ok
      ? `Connected to ${res.bucketName} (${res.latencyMs} ms)`
      : `Failed: ${res.error}`;
  }

  let ghConnected: boolean | null = null;
  let ghSummary = isGitHubConfigured(env)
    ? `Configured for GitHub App #${env.GITHUB_APP_ID}`
    : 'GitHub App credentials missing.';
  if (runLiveChecks && isGitHubConfigured(env)) {
    try {
      const octokit = await getInstallationOctokit();
      const { data } = await octokit.rest.apps.listReposAccessibleToInstallation({ per_page: 5 });
      ghConnected = true;
      ghSummary = `Connected (${data.total_count} authorized repositories)`;
    } catch (err) {
      ghConnected = false;
      ghSummary = err instanceof Error ? err.message : 'GitHub connection failed';
    }
  }

  let vercelConnected: boolean | null = null;
  let vercelSummary = isVercelConfigured(env)
    ? 'Configured with explicit project allowlist.'
    : 'Vercel API token or project allowlist missing.';
  if (runLiveChecks && isVercelConfigured(env)) {
    try {
      const res = await listAllowedVercelDeployments();
      vercelConnected = true;
      vercelSummary = `Connected (${res.projects.length} allowlisted projects)`;
    } catch (err) {
      vercelConnected = false;
      vercelSummary = err instanceof Error ? err.message : 'Vercel connection failed';
    }
  }

  return [
    {
      id: 'auth',
      name: 'Google OAuth & Owner Allowlist',
      configured: authCheck.configured,
      connected: authCheck.configured,
      mode: authCheck.configured ? 'live' : 'unconfigured',
      summary: authCheck.configured
        ? 'Single-user verified Google OAuth active.'
        : `Missing: ${authCheck.missing.join(', ')}`,
      missingVars: authCheck.missing,
      setupHint: 'Configure Google OAuth Web client and ADMIN_EMAIL.',
      docsPath: 'docs/GOOGLE-OAUTH-SETUP.md',
      lastCheckedAt: runLiveChecks ? now : undefined,
    },
    {
      id: 'd1',
      name: 'Cloudflare D1 Metadata Database',
      configured: d1Configured || localSqlite,
      connected: d1Connected,
      mode: d1Configured ? 'live' : localSqlite ? 'local-sqlite' : 'unconfigured',
      summary: d1Summary,
      missingVars: d1Configured
        ? []
        : ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_D1_DATABASE_ID', 'CLOUDFLARE_D1_API_TOKEN'],
      setupHint: 'Use D1 REST API in production; local SQLite is available only in dev/test.',
      docsPath: 'docs/CLOUDFLARE-D1-SETUP.md',
      lastCheckedAt: runLiveChecks ? now : undefined,
    },
    {
      id: 'r2_private',
      name: 'Cloudflare R2 Private Vault',
      configured: isR2PrivateConfigured(env),
      connected: r2PrivConnected,
      mode: isR2PrivateConfigured(env) ? 'live' : 'unconfigured',
      summary: r2PrivSummary,
      missingVars: isR2PrivateConfigured(env)
        ? []
        : [
            'R2_ACCOUNT_ID',
            'R2_PRIVATE_BUCKET',
            'R2_PRIVATE_ACCESS_KEY_ID',
            'R2_PRIVATE_SECRET_ACCESS_KEY',
          ],
      setupHint: 'Disable public access and configure explicit origin CORS.',
      docsPath: 'docs/CLOUDFLARE-R2-SETUP.md',
      lastCheckedAt: runLiveChecks ? now : undefined,
    },
    {
      id: 'r2_public',
      name: 'Cloudflare R2 Publication Bucket',
      configured: isR2PublicConfigured(env),
      connected: r2PubConnected,
      mode: isR2PublicConfigured(env) ? 'live' : 'unconfigured',
      summary: r2PubSummary,
      missingVars: isR2PublicConfigured(env)
        ? []
        : [
            'R2_ACCOUNT_ID',
            'R2_PUBLIC_BUCKET',
            'R2_PUBLIC_ACCESS_KEY_ID',
            'R2_PUBLIC_SECRET_ACCESS_KEY',
          ],
      setupHint: 'Used strictly for approved resume & portfolio publication assets via signed URLs.',
      docsPath: 'docs/CLOUDFLARE-R2-SETUP.md',
      lastCheckedAt: runLiveChecks ? now : undefined,
    },
    {
      id: 'github',
      name: 'GitHub App Installation',
      configured: isGitHubConfigured(env),
      connected: ghConnected,
      mode: isGitHubConfigured(env) ? 'live' : 'unconfigured',
      summary: ghSummary,
      missingVars: isGitHubConfigured(env)
        ? []
        : ['GITHUB_APP_ID', 'GITHUB_APP_INSTALLATION_ID', 'GITHUB_APP_PRIVATE_KEY_BASE64'],
      setupHint: 'Grant minimum repository permissions to selected repositories only.',
      docsPath: 'docs/GITHUB-APP-SETUP.md',
      lastCheckedAt: runLiveChecks ? now : undefined,
    },
    {
      id: 'vercel',
      name: 'Vercel Deployment Center',
      configured: isVercelConfigured(env),
      connected: vercelConnected,
      mode: isVercelConfigured(env) ? 'live' : 'unconfigured',
      summary: vercelSummary,
      missingVars: isVercelConfigured(env) ? [] : ['VERCEL_API_TOKEN', 'VERCEL_ALLOWED_PROJECT_IDS'],
      setupHint: 'Keep read-only by default with explicit project allowlist.',
      docsPath: 'docs/VERCEL-DEPLOYMENT.md',
      lastCheckedAt: runLiveChecks ? now : undefined,
    },
  ];
}
