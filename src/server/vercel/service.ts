import { getAllowedVercelProjectIds, isVercelConfigured, parseEnv } from '@/lib/env';
import { recordAuditEvent, sanitizeErrorSummary } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';

export interface VercelDeploymentSummary {
  uid: string;
  name: string;
  projectId: string;
  url: string;
  inspectorUrl: string;
  target: 'production' | 'preview' | null;
  state: string;
  createdAt: number;
  gitBranch: string | null;
  gitCommitSha: string | null;
  gitCommitMessage: string | null;
}

export interface VercelProjectSummary {
  id: string;
  name: string;
  framework: string | null;
  updatedAt: number | null;
}

async function vercelFetch<T>(pathWithQuery: string, init?: RequestInit): Promise<T> {
  const env = parseEnv();
  if (!isVercelConfigured(env)) {
    throw new HttpError(
      503,
      'VERCEL_UNCONFIGURED',
      'Vercel integration requires VERCEL_API_TOKEN and VERCEL_ALLOWED_PROJECT_IDS.',
    );
  }

  const base = new URL(`https://api.vercel.com${pathWithQuery}`);
  if (env.VERCEL_TEAM_ID && !base.searchParams.has('teamId')) {
    base.searchParams.set('teamId', env.VERCEL_TEAM_ID);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(base.toString(), {
      ...init,
      headers: {
        Authorization: `Bearer ${env.VERCEL_API_TOKEN!}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new HttpError(
        res.status >= 500 ? 502 : res.status,
        'VERCEL_API_ERROR',
        sanitizeErrorSummary(errText) || `Vercel API returned HTTP ${res.status}`,
      );
    }

    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function listAllowedVercelDeployments(): Promise<{
  projects: VercelProjectSummary[];
  deployments: VercelDeploymentSummary[];
  redeployEnabled: boolean;
}> {
  const env = parseEnv();
  const allowedIds = getAllowedVercelProjectIds(env);
  if (!isVercelConfigured(env) || allowedIds.length === 0) {
    throw new HttpError(
      503,
      'VERCEL_UNCONFIGURED',
      'Configure VERCEL_API_TOKEN and VERCEL_ALLOWED_PROJECT_IDS to inspect deployments.',
    );
  }

  const projects: VercelProjectSummary[] = [];
  const deployments: VercelDeploymentSummary[] = [];

  for (const projectId of allowedIds.slice(0, 10)) {
    const [proj, depList] = await Promise.all([
      vercelFetch<{ id: string; name: string; framework?: string | null; updatedAt?: number }>(
        `/v9/projects/${encodeURIComponent(projectId)}`,
      ),
      vercelFetch<{
        deployments: Array<{
          uid: string;
          name: string;
          url: string;
          inspectorUrl?: string;
          target?: 'production' | 'preview' | null;
          state?: string;
          readyState?: string;
          created?: number;
          createdAt?: number;
          meta?: Record<string, string>;
        }>;
      }>(`/v6/deployments?projectId=${encodeURIComponent(projectId)}&limit=10`),
    ]);

    projects.push({
      id: proj.id,
      name: proj.name,
      framework: proj.framework ?? null,
      updatedAt: proj.updatedAt ?? null,
    });

    for (const d of depList.deployments ?? []) {
      deployments.push({
        uid: d.uid,
        name: d.name,
        projectId: proj.id,
        url: d.url ? `https://${d.url}` : '',
        inspectorUrl: d.inspectorUrl ?? `https://vercel.com`,
        target: d.target ?? null,
        state: d.readyState ?? d.state ?? 'UNKNOWN',
        createdAt: d.createdAt ?? d.created ?? Date.now(),
        gitBranch: d.meta?.githubCommitRef ?? null,
        gitCommitSha: d.meta?.githubCommitSha ?? null,
        gitCommitMessage: d.meta?.githubCommitMessage ?? null,
      });
    }
  }

  deployments.sort((a, b) => b.createdAt - a.createdAt);

  return {
    projects,
    deployments: deployments.slice(0, 25),
    redeployEnabled: env.VERCEL_ALLOW_REDEPLOY === 'true',
  };
}

export async function getDeploymentBuildEvents(deploymentId: string) {
  const env = parseEnv();
  const allowedIds = new Set(getAllowedVercelProjectIds(env));
  const detail = await vercelFetch<{
    id: string;
    projectId: string;
    readyState?: string;
    url?: string;
  }>(`/v13/deployments/${encodeURIComponent(deploymentId)}`);

  if (!allowedIds.has(detail.projectId)) {
    throw new HttpError(403, 'PROJECT_NOT_ALLOWED', 'Deployment project is not in allowlist.');
  }

  const events = await vercelFetch<
    Array<{
      type?: string;
      created?: number;
      payload?: { text?: string };
    }>
  >(`/v2/deployments/${encodeURIComponent(deploymentId)}/events`);

  return {
    id: detail.id,
    state: detail.readyState ?? 'UNKNOWN',
    events: (Array.isArray(events) ? events : []).slice(-60).map((ev) => ({
      type: ev.type ?? 'log',
      created: ev.created ?? null,
      // Scrub potential tokens/secrets from build event text
      text: sanitizeErrorSummary(ev.payload?.text ?? '') ?? '',
    })),
  };
}

export async function triggerVercelRedeploy(params: {
  userId: string;
  deploymentId: string;
  projectName: string;
  projectId: string;
}) {
  const env = parseEnv();
  if (env.VERCEL_ALLOW_REDEPLOY !== 'true') {
    throw new HttpError(
      403,
      'REDEPLOY_DISABLED',
      'Vercel deployments are read-only. Set VERCEL_ALLOW_REDEPLOY=true to permit manual redeployments.',
    );
  }

  const allowedIds = new Set(getAllowedVercelProjectIds(env));
  if (!allowedIds.has(params.projectId)) {
    throw new HttpError(403, 'PROJECT_NOT_ALLOWED', 'Project is not in VERCEL_ALLOWED_PROJECT_IDS.');
  }

  const created = await vercelFetch<{ id: string; url: string; readyState?: string }>(
    '/v13/deployments',
    {
      method: 'POST',
      body: JSON.stringify({
        deploymentId: params.deploymentId,
        name: params.projectName,
      }),
    },
  );

  await recordAuditEvent({
    userId: params.userId,
    action: 'vercel.redeploy_triggered',
    targetType: 'deployment',
    targetId: created.id,
    status: 'succeeded',
    metadata: { sourceDeploymentId: params.deploymentId, projectId: params.projectId },
  });

  return created;
}
