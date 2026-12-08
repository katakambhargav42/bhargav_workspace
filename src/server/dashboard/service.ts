import {
  isAuthConfigured,
  isGitHubConfigured,
  isR2PrivateConfigured,
  isR2PublicConfigured,
  isVercelConfigured,
  parseEnv,
} from '@/lib/env';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { listAuthorizedRepositories } from '@/server/github/service';
import { getStorageBreakdown } from '@/server/storage/quota';
import { listAllowedVercelDeployments } from '@/server/vercel/service';

export async function getDashboardOverview(userId: string) {
  const env = parseEnv();
  const db = getDbClient();

  const [
    storage,
    filesCountRow,
    docsCountRow,
    certsCountRow,
    resumesCountRow,
    publishedResumeRow,
    recentFiles,
    favoriteFiles,
    recentAudit,
  ] = await Promise.all([
    getStorageBreakdown(userId),
    db.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM files WHERE user_id = ? AND deleted_at IS NULL',
      [userId],
    ),
    db.queryOne<{ count: number }>(
      "SELECT COUNT(*) AS count FROM files WHERE user_id = ? AND deleted_at IS NULL AND extension IN ('pdf','docx','xlsx','pptx','txt','csv')",
      [userId],
    ),
    db.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM certificates WHERE user_id = ? AND deleted_at IS NULL',
      [userId],
    ),
    db.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM resumes WHERE user_id = ? AND deleted_at IS NULL',
      [userId],
    ),
    db.queryOne<{ metadata_json: string; published_at: string }>(
      "SELECT metadata_json, published_at FROM publications WHERE user_id = ? AND resource_type = 'resume' AND is_active = 1 LIMIT 1",
      [userId],
    ),
    db.query<{ id: string; name: string; category: string; size_bytes: number; updated_at: string }>(
      'SELECT id, name, category, size_bytes, updated_at FROM files WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 6',
      [userId],
    ),
    db.query<{ id: string; name: string; category: string; size_bytes: number }>(
      'SELECT id, name, category, size_bytes FROM files WHERE user_id = ? AND is_favorite = 1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 6',
      [userId],
    ),
    db.query<{ id: string; action: string; target_type: string; status: string; created_at: string }>(
      'SELECT id, action, target_type, status, created_at FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 8',
      [userId],
    ),
  ]);

  let githubRepoCount: number | null = null;
  let favoriteRepos: Array<{ fullName: string; language: string | null; defaultBranch: string }> = [];
  let githubError: string | null = null;

  if (isGitHubConfigured(env)) {
    try {
      const repos = await listAuthorizedRepositories(userId);
      githubRepoCount = repos.length;
      favoriteRepos = repos
        .filter((r) => r.isFavorite)
        .slice(0, 5)
        .map((r) => ({
          fullName: r.fullName,
          language: r.language,
          defaultBranch: r.defaultBranch,
        }));
    } catch (err) {
      githubError = err instanceof Error ? err.message : 'GitHub unreachable';
    }
  }

  let recentDeployments: Array<{
    uid: string;
    name: string;
    state: string;
    target: string | null;
    createdAt: number;
    url: string;
  }> = [];
  let vercelError: string | null = null;

  if (isVercelConfigured(env)) {
    try {
      const depRes = await listAllowedVercelDeployments();
      recentDeployments = depRes.deployments.slice(0, 5).map((d) => ({
        uid: d.uid,
        name: d.name,
        state: d.state,
        target: d.target,
        createdAt: d.createdAt,
        url: d.url,
      }));
    } catch (err) {
      vercelError = err instanceof Error ? err.message : 'Vercel unreachable';
    }
  }

  let publishedResumeInfo: { title: string; versionLabel: string; publishedAt: string } | null = null;
  if (publishedResumeRow) {
    try {
      const parsed = JSON.parse(publishedResumeRow.metadata_json) as {
        resumeTitle?: string;
        versionLabel?: string;
      };
      publishedResumeInfo = {
        title: parsed.resumeTitle ?? 'Published Resume',
        versionLabel: parsed.versionLabel ?? 'Current',
        publishedAt: publishedResumeRow.published_at,
      };
    } catch {
      publishedResumeInfo = {
        title: 'Published Resume',
        versionLabel: 'Current',
        publishedAt: publishedResumeRow.published_at,
      };
    }
  }

  return {
    counts: {
      totalFiles: Number(filesCountRow?.count ?? 0),
      documents: Number(docsCountRow?.count ?? 0),
      certificates: Number(certsCountRow?.count ?? 0),
      resumes: Number(resumesCountRow?.count ?? 0),
      githubRepos: githubRepoCount,
    },
    storage,
    publishedResume: publishedResumeInfo,
    recentFiles: recentFiles.map((f) => ({
      id: f.id,
      name: f.name,
      category: f.category,
      sizeBytes: Number(f.size_bytes),
      updatedAt: f.updated_at,
    })),
    favoriteFiles: favoriteFiles.map((f) => ({
      id: f.id,
      name: f.name,
      category: f.category,
      sizeBytes: Number(f.size_bytes),
    })),
    favoriteRepos,
    recentDeployments,
    recentActivity: recentAudit.map((a) => ({
      id: a.id,
      action: a.action,
      targetType: a.target_type,
      status: a.status,
      createdAt: a.created_at,
    })),
    integrations: {
      auth: isAuthConfigured(env).configured,
      database: isDatabaseAvailable(),
      r2Private: isR2PrivateConfigured(env),
      r2Public: isR2PublicConfigured(env),
      github: isGitHubConfigured(env) && !githubError,
      githubConfigured: isGitHubConfigured(env),
      githubError,
      vercel: isVercelConfigured(env) && !vercelError,
      vercelConfigured: isVercelConfigured(env),
      vercelError,
    },
  };
}
