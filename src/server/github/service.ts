import crypto from 'node:crypto';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { DEFAULT_PROTECTED_BRANCHES, MAX_EDITOR_FILE_BYTES } from '@/lib/constants';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import { assertRepoAuthorized, getInstallationOctokit } from './client';
import {
  detectLfsPointer,
  isLikelyBinaryBuffer,
  isProtectedBranch,
  isValidRepoPath,
  validateCommitPlan,
  type StagedFileChange,
} from './safety';

function renderSafeMarkdown(markdown: string): string {
  const rawHtml = marked.parse(markdown, { async: false, gfm: true, breaks: true }) as string;
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'p',
      'br',
      'hr',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
      'strong',
      'em',
      'del',
      'a',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'img',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      code: ['class'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', {
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
    },
  });
}

export interface RepoSummary {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  private: boolean;
  language: string | null;
  defaultBranch: string;
  stargazersCount: number;
  forksCount: number;
  updatedAt: string | null;
  htmlUrl: string;
  isFavorite: boolean;
  protectedBranches: string[];
}

export async function listAuthorizedRepositories(userId: string): Promise<RepoSummary[]> {
  const octokit = await getInstallationOctokit();
  const repos = await octokit.paginate(octokit.rest.apps.listReposAccessibleToInstallation, {
    per_page: 100,
  });

  const prefMap = new Map<
    string,
    { isFavorite: boolean; protectedBranches: string[] }
  >();

  if (isDatabaseAvailable()) {
    const db = getDbClient();
    const prefs = await db.query<{
      full_name: string;
      is_favorite: number;
      protected_branches_json: string;
    }>('SELECT full_name, is_favorite, protected_branches_json FROM repository_preferences WHERE user_id = ?', [
      userId,
    ]);
    for (const p of prefs) {
      let protectedBranches = [...DEFAULT_PROTECTED_BRANCHES] as string[];
      try {
        protectedBranches = JSON.parse(p.protected_branches_json) as string[];
      } catch {
        // default
      }
      prefMap.set(p.full_name.toLowerCase(), {
        isFavorite: Boolean(p.is_favorite),
        protectedBranches,
      });
    }
  }

  return repos.map((r) => {
    const pref = prefMap.get(r.full_name.toLowerCase());
    return {
      id: Number(r.id),
      owner: r.owner.login,
      name: r.name,
      fullName: r.full_name,
      description: r.description ?? null,
      private: r.private,
      language: r.language ?? null,
      defaultBranch: r.default_branch,
      stargazersCount: r.stargazers_count,
      forksCount: r.forks_count,
      updatedAt: r.updated_at ?? null,
      htmlUrl: r.html_url,
      isFavorite: pref?.isFavorite ?? false,
      protectedBranches: pref?.protectedBranches ?? [...DEFAULT_PROTECTED_BRANCHES],
    };
  });
}

export async function toggleRepositoryFavorite(params: {
  userId: string;
  owner: string;
  repo: string;
  isFavorite: boolean;
}): Promise<void> {
  const db = getDbClient();
  const fullName = `${params.owner}/${params.repo}`;
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO repository_preferences (
      id, user_id, owner, repo, full_name, is_favorite,
      protected_branches_json, last_opened_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, full_name) DO UPDATE SET
      is_favorite = excluded.is_favorite,
      updated_at = excluded.updated_at`,
    [
      crypto.randomUUID(),
      params.userId,
      params.owner,
      params.repo,
      fullName,
      params.isFavorite ? 1 : 0,
      JSON.stringify(DEFAULT_PROTECTED_BRANCHES),
      now,
      now,
      now,
    ],
  );
}

export async function getRepositoryOverview(userId: string, owner: string, repo: string) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, owner, repo);

  const [{ data: repoData }, branchesRes] = await Promise.all([
    octokit.rest.repos.get({ owner, repo }),
    octokit.rest.repos.listBranches({ owner, repo, per_page: 50 }),
  ]);

  let readmeHtml: string | null = null;
  try {
    const { data: readme } = await octokit.rest.repos.getReadme({ owner, repo });
    if ('content' in readme && readme.content) {
      const md = Buffer.from(readme.content, 'base64').toString('utf8');
      readmeHtml = renderSafeMarkdown(md);
    }
  } catch {
    readmeHtml = null;
  }

  let isFavorite = false;
  if (isDatabaseAvailable()) {
    const db = getDbClient();
    const pref = await db.queryOne<{ is_favorite: number }>(
      'SELECT is_favorite FROM repository_preferences WHERE user_id = ? AND LOWER(full_name) = ?',
      [userId, `${owner}/${repo}`.toLowerCase()],
    );
    isFavorite = Boolean(pref?.is_favorite);
  }

  return {
    repo: {
      id: repoData.id,
      owner: repoData.owner.login,
      name: repoData.name,
      fullName: repoData.full_name,
      description: repoData.description,
      private: repoData.private,
      language: repoData.language,
      defaultBranch: repoData.default_branch,
      stargazersCount: repoData.stargazers_count,
      forksCount: repoData.forks_count,
      openIssuesCount: repoData.open_issues_count,
      updatedAt: repoData.updated_at,
      htmlUrl: repoData.html_url,
      isFavorite,
    },
    branches: branchesRes.data.map((b) => ({
      name: b.name,
      sha: b.commit.sha,
      protected: b.protected || isProtectedBranch(b.name),
    })),
    readmeHtml,
  };
}

export async function getRepoContents(params: {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}) {
  const octokit = await getInstallationOctokit();
  const authRepo = await assertRepoAuthorized(octokit, params.owner, params.repo);
  const targetRef = params.ref || authRepo.defaultBranch;
  const targetPath = params.path?.replace(/^\/+|\/+$/g, '') ?? '';

  if (targetPath && !isValidRepoPath(targetPath)) {
    throw new HttpError(400, 'INVALID_REPO_PATH', 'Repository path is invalid.');
  }

  try {
    const { data } = await octokit.rest.repos.getContent({
      owner: params.owner,
      repo: params.repo,
      path: targetPath,
      ref: targetRef,
    });

    if (Array.isArray(data)) {
      return {
        kind: 'directory' as const,
        ref: targetRef,
        path: targetPath,
        entries: data
          .map((item) => ({
            name: item.name,
            path: item.path,
            type: item.type,
            size: item.size,
            sha: item.sha,
            htmlUrl: item.html_url ?? null,
          }))
          .sort((a, b) => {
            if (a.type === 'dir' && b.type !== 'dir') return -1;
            if (a.type !== 'dir' && b.type === 'dir') return 1;
            return a.name.localeCompare(b.name);
          }),
      };
    }

    if (data.type === 'symlink') {
      return {
        kind: 'special' as const,
        specialType: 'symlink',
        path: data.path,
        target: (data as { target?: string }).target ?? null,
        message: 'Symbolic link target is not expanded automatically for security.',
      };
    }

    if (data.type === 'submodule') {
      return {
        kind: 'special' as const,
        specialType: 'submodule',
        path: data.path,
        submoduleUrl: (data as { submodule_git_url?: string }).submodule_git_url ?? null,
        message: 'Git submodule points to an external repository.',
      };
    }

    const size = data.size ?? 0;
    const ext = data.name.split('.').pop()?.toLowerCase() ?? '';
    const isImage = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);

    if (size > MAX_EDITOR_FILE_BYTES && !isImage) {
      return {
        kind: 'large' as const,
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        htmlUrl: data.html_url ?? null,
        message: `File is ${size} bytes (exceeds ${MAX_EDITOR_FILE_BYTES / 1024} KB studio limit). View or download on GitHub.`,
      };
    }

    if (!('content' in data) || !data.content) {
      return {
        kind: 'binary' as const,
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        htmlUrl: data.html_url ?? null,
        message: 'File content is unavailable inline (too large or binary blob).',
      };
    }

    const buf = Buffer.from(data.content, 'base64');

    if (isImage) {
      const mimeMap: Record<string, string> = {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        gif: 'image/gif',
      };
      return {
        kind: 'image' as const,
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        dataUrl: `data:${mimeMap[ext] ?? 'image/png'};base64,${buf.toString('base64')}`,
      };
    }

    if (isLikelyBinaryBuffer(buf)) {
      return {
        kind: 'binary' as const,
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        htmlUrl: data.html_url ?? null,
        message: 'Binary file detected. Inline editing is disabled to prevent data corruption.',
      };
    }

    const text = buf.toString('utf8');
    if (detectLfsPointer(text)) {
      return {
        kind: 'special' as const,
        specialType: 'git-lfs',
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        message: 'Git LFS pointer detected. Large media blobs are stored outside standard Git trees.',
      };
    }

    return {
      kind: 'file' as const,
      path: data.path,
      name: data.name,
      size,
      sha: data.sha,
      ref: targetRef,
      content: text,
      htmlUrl: data.html_url ?? null,
    };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      return {
        kind: 'empty' as const,
        ref: targetRef,
        path: targetPath,
        entries: [],
        message: 'Repository or path is empty.',
      };
    }
    throw err;
  }
}

export async function createRepoBranch(params: {
  userId: string;
  owner: string;
  repo: string;
  newBranch: string;
  fromBranch: string;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const cleanNew = params.newBranch.trim();
  if (!/^[a-zA-Z0-9._/-]+$/.test(cleanNew) || cleanNew.includes('..')) {
    throw new HttpError(400, 'INVALID_BRANCH_NAME', 'Branch name contains invalid characters.');
  }

  const { data: baseRef } = await octokit.rest.git.getRef({
    owner: params.owner,
    repo: params.repo,
    ref: `heads/${params.fromBranch}`,
  });

  const { data: created } = await octokit.rest.git.createRef({
    owner: params.owner,
    repo: params.repo,
    ref: `refs/heads/${cleanNew}`,
    sha: baseRef.object.sha,
  });

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.branch_created',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}`,
    status: 'succeeded',
    metadata: { branch: cleanNew, fromBranch: params.fromBranch, sha: baseRef.object.sha },
  });

  return { name: cleanNew, sha: created.object.sha };
}

export async function compareRepoBranches(params: {
  owner: string;
  repo: string;
  base: string;
  head: string;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);
  const { data } = await octokit.rest.repos.compareCommitsWithBasehead({
    owner: params.owner,
    repo: params.repo,
    basehead: `${params.base}...${params.head}`,
  });
  return {
    status: data.status,
    aheadBy: data.ahead_by,
    behindBy: data.behind_by,
    totalCommits: data.total_commits,
    htmlUrl: data.html_url,
    files: (data.files ?? []).map((f) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ?? null,
    })),
  };
}

export async function listRepoCommits(params: {
  owner: string;
  repo: string;
  sha?: string;
  page?: number;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const { data } = await octokit.rest.repos.listCommits({
    owner: params.owner,
    repo: params.repo,
    sha: params.sha,
    per_page: 25,
    page: params.page ?? 1,
  });

  return data.map((c) => ({
    sha: c.sha,
    message: c.commit.message,
    authorName: c.commit.author?.name ?? c.author?.login ?? 'Unknown',
    date: c.commit.author?.date ?? null,
    htmlUrl: c.html_url,
  }));
}

export async function getCommitDetail(params: { owner: string; repo: string; sha: string }) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const { data } = await octokit.rest.repos.getCommit({
    owner: params.owner,
    repo: params.repo,
    ref: params.sha,
  });

  return {
    sha: data.sha,
    message: data.commit.message,
    authorName: data.commit.author?.name ?? data.author?.login ?? 'Unknown',
    date: data.commit.author?.date ?? null,
    htmlUrl: data.html_url,
    stats: {
      total: data.stats?.total ?? 0,
      additions: data.stats?.additions ?? 0,
      deletions: data.stats?.deletions ?? 0,
    },
    files: (data.files ?? []).map((f) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ?? null,
    })),
  };
}

/**
 * Performs an atomic multi-file Git commit against an expected base commit SHA
 * using the GitHub Git Database API without force pushing.
 */
export async function commitStagedChanges(params: {
  userId: string;
  owner: string;
  repo: string;
  branch: string;
  expectedBaseSha: string;
  message: string;
  changes: StagedFileChange[];
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const validation = validateCommitPlan({
    branch: params.branch,
    message: params.message,
    changes: params.changes,
  });
  if (!validation.ok) {
    throw new HttpError(400, 'COMMIT_VALIDATION_FAILED', validation.reason);
  }

  const { data: branchInfo } = await octokit.rest.repos.getBranch({
    owner: params.owner,
    repo: params.repo,
    branch: params.branch,
  });

  if (branchInfo.protected) {
    throw new HttpError(
      403,
      'BRANCH_PROTECTED',
      `GitHub marks "${params.branch}" as a protected branch. Direct commits are blocked.`,
    );
  }

  const currentSha = branchInfo.commit.sha;
  if (params.expectedBaseSha && currentSha !== params.expectedBaseSha) {
    await recordAuditEvent({
      userId: params.userId,
      action: 'github.commit_conflict',
      targetType: 'repository',
      targetId: `${params.owner}/${params.repo}`,
      status: 'rejected',
      error: `Expected ${params.expectedBaseSha}, remote is at ${currentSha}`,
    });
    throw new HttpError(
      409,
      'COMMIT_CONFLICT',
      `Branch "${params.branch}" advanced remotely (${currentSha.slice(0, 7)}). Refresh the repository state before committing.`,
    );
  }

  const { data: baseCommit } = await octokit.rest.git.getCommit({
    owner: params.owner,
    repo: params.repo,
    commit_sha: currentSha,
  });

  const treeEntries: Array<{
    path: string;
    mode: '100644';
    type: 'blob';
    sha: string | null;
  }> = [];

  for (const change of params.changes) {
    if (change.action === 'delete') {
      treeEntries.push({
        path: change.path,
        mode: '100644',
        type: 'blob',
        sha: null,
      });
      continue;
    }

    if (change.action === 'rename' && change.previousPath) {
      treeEntries.push({
        path: change.previousPath,
        mode: '100644',
        type: 'blob',
        sha: null,
      });
    }

    const { data: blob } = await octokit.rest.git.createBlob({
      owner: params.owner,
      repo: params.repo,
      content: Buffer.from(change.content ?? '', 'utf8').toString('base64'),
      encoding: 'base64',
    });

    treeEntries.push({
      path: change.path,
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    });
  }

  const { data: newTree } = await octokit.rest.git.createTree({
    owner: params.owner,
    repo: params.repo,
    base_tree: baseCommit.tree.sha,
    tree: treeEntries,
  });

  const { data: newCommit } = await octokit.rest.git.createCommit({
    owner: params.owner,
    repo: params.repo,
    message: params.message.trim(),
    tree: newTree.sha,
    parents: [currentSha],
  });

  // Never force-update branch ref
  await octokit.rest.git.updateRef({
    owner: params.owner,
    repo: params.repo,
    ref: `heads/${params.branch}`,
    sha: newCommit.sha,
    force: false,
  });

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.commit_created',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}`,
    status: 'succeeded',
    metadata: {
      branch: params.branch,
      commitSha: newCommit.sha,
      fileCount: params.changes.length,
    },
  });

  return {
    sha: newCommit.sha,
    message: newCommit.message,
    htmlUrl: `https://github.com/${params.owner}/${params.repo}/commit/${newCommit.sha}`,
  };
}

export async function listPullRequests(params: {
  owner: string;
  repo: string;
  state?: 'open' | 'closed' | 'all';
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);
  const { data } = await octokit.rest.pulls.list({
    owner: params.owner,
    repo: params.repo,
    state: params.state ?? 'open',
    per_page: 30,
  });

  return data.map((pr) => ({
    number: pr.number,
    title: pr.title,
    state: pr.state,
    draft: pr.draft ?? false,
    headRef: pr.head.ref,
    baseRef: pr.base.ref,
    author: pr.user?.login ?? 'unknown',
    createdAt: pr.created_at,
    updatedAt: pr.updated_at,
    htmlUrl: pr.html_url,
  }));
}

export async function getPullRequestDetail(params: {
  owner: string;
  repo: string;
  pullNumber: number;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const [{ data: pr }, { data: files }] = await Promise.all([
    octokit.rest.pulls.get({
      owner: params.owner,
      repo: params.repo,
      pull_number: params.pullNumber,
    }),
    octokit.rest.pulls.listFiles({
      owner: params.owner,
      repo: params.repo,
      pull_number: params.pullNumber,
      per_page: 50,
    }),
  ]);

  return {
    number: pr.number,
    title: pr.title,
    body: pr.body,
    state: pr.state,
    merged: pr.merged,
    mergeable: pr.mergeable,
    mergeableState: pr.mergeable_state,
    headRef: pr.head.ref,
    baseRef: pr.base.ref,
    htmlUrl: pr.html_url,
    files: files.map((f) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ?? null,
    })),
  };
}

export async function createPullRequest(params: {
  userId: string;
  owner: string;
  repo: string;
  title: string;
  body?: string;
  head: string;
  base: string;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const { data } = await octokit.rest.pulls.create({
    owner: params.owner,
    repo: params.repo,
    title: params.title.trim(),
    body: params.body?.trim(),
    head: params.head,
    base: params.base,
  });

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.pull_request_created',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}#${data.number}`,
    status: 'succeeded',
    metadata: { head: params.head, base: params.base },
  });

  return { number: data.number, htmlUrl: data.html_url, title: data.title };
}

export async function mergePullRequest(params: {
  userId: string;
  owner: string;
  repo: string;
  pullNumber: number;
  mergeMethod?: 'merge' | 'squash' | 'rebase';
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const { data } = await octokit.rest.pulls.merge({
    owner: params.owner,
    repo: params.repo,
    pull_number: params.pullNumber,
    merge_method: params.mergeMethod ?? 'squash',
  });

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.pull_request_merged',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}#${params.pullNumber}`,
    status: 'succeeded',
    metadata: { sha: data.sha, method: params.mergeMethod ?? 'squash' },
  });

  return { merged: data.merged, message: data.message, sha: data.sha };
}

export async function listRepoIssues(params: {
  owner: string;
  repo: string;
  state?: 'open' | 'closed' | 'all';
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);
  const { data } = await octokit.rest.issues.listForRepo({
    owner: params.owner,
    repo: params.repo,
    state: params.state ?? 'open',
    per_page: 30,
  });

  return data
    .filter((item) => !item.pull_request)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      body: issue.body ?? '',
      state: issue.state as 'open' | 'closed',
      author: issue.user?.login ?? 'unknown',
      comments: issue.comments,
      createdAt: issue.created_at,
      updatedAt: issue.updated_at,
      htmlUrl: issue.html_url,
    }));
}

export async function createRepoIssue(params: {
  userId: string;
  owner: string;
  repo: string;
  title: string;
  body?: string;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);
  const { data } = await octokit.rest.issues.create({
    owner: params.owner,
    repo: params.repo,
    title: params.title.trim(),
    body: params.body?.trim(),
  });

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.issue_created',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}#${data.number}`,
    status: 'succeeded',
  });

  return { number: data.number, htmlUrl: data.html_url, title: data.title };
}

export async function updateRepoIssue(params: {
  userId: string;
  owner: string;
  repo: string;
  issueNumber: number;
  title?: string;
  body?: string;
  state?: 'open' | 'closed';
  comment?: string;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  if (params.comment?.trim()) {
    await octokit.rest.issues.createComment({
      owner: params.owner,
      repo: params.repo,
      issue_number: params.issueNumber,
      body: params.comment.trim(),
    });
  }

  if (params.title !== undefined || params.body !== undefined || params.state !== undefined) {
    await octokit.rest.issues.update({
      owner: params.owner,
      repo: params.repo,
      issue_number: params.issueNumber,
      title: params.title,
      body: params.body,
      state: params.state,
    });
  }

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.issue_updated',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}#${params.issueNumber}`,
    status: 'succeeded',
  });
}

export async function listRepoActions(params: { owner: string; repo: string }) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const [workflowsRes, runsRes] = await Promise.all([
    octokit.rest.actions.listRepoWorkflows({ owner: params.owner, repo: params.repo, per_page: 25 }),
    octokit.rest.actions.listWorkflowRunsForRepo({
      owner: params.owner,
      repo: params.repo,
      per_page: 20,
    }),
  ]);

  return {
    workflows: workflowsRes.data.workflows.map((w) => ({
      id: w.id,
      name: w.name,
      path: w.path,
      state: w.state,
      htmlUrl: w.html_url,
    })),
    runs: runsRes.data.workflow_runs.map((r) => ({
      id: r.id,
      name: r.name ?? 'Workflow Run',
      status: r.status,
      conclusion: r.conclusion,
      branch: r.head_branch,
      sha: r.head_sha,
      createdAt: r.created_at,
      htmlUrl: r.html_url,
    })),
  };
}
