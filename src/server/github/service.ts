import crypto from 'node:crypto';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import {
  DEFAULT_PROTECTED_BRANCHES,
  GITHUB_SAFE_INLINE_PREVIEW_MIMES,
  MAX_EDITOR_FILE_BYTES,
  MAX_GITHUB_UPLOAD_REQUEST_BYTES,
} from '@/lib/constants';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import { assertRepoAuthorized, getInstallationOctokit } from './client';
import {
  detectLfsPointer,
  isLikelyBinaryBuffer,
  isProtectedBranch,
  isValidRepoPath,
  normalizeRepoRelativePath,
  resolveDuplicateRepoPath,
  validateCommitPlan,
  validateGitHubUploadBatch,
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
    const isImage = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico'].includes(ext);
    const isPdf = ext === 'pdf';

    if (isPdf) {
      return {
        kind: 'pdf' as const,
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        ref: targetRef,
        htmlUrl: data.html_url ?? null,
      };
    }

    if (size > MAX_EDITOR_FILE_BYTES && !isImage) {
      return {
        kind: 'large' as const,
        path: data.path,
        name: data.name,
        size,
        sha: data.sha,
        htmlUrl: data.html_url ?? null,
        message: `File is ${size} bytes (exceeds ${MAX_EDITOR_FILE_BYTES / 1024} KB studio limit). Download or view on GitHub.`,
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
        ico: 'image/x-icon',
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
  path?: string;
  page?: number;
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const { data } = await octokit.rest.repos.listCommits({
    owner: params.owner,
    repo: params.repo,
    sha: params.sha,
    path: params.path || undefined,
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
 * Lists folders and file blobs in a branch tree for destination selection and duplicate detection.
 */
export async function listBranchTreePaths(params: {
  owner: string;
  repo: string;
  branch: string;
}): Promise<{
  branchSha: string;
  dirs: string[];
  files: Array<{ path: string; sha: string; size: number }>;
  truncated: boolean;
}> {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  try {
    const { data: branchInfo } = await octokit.rest.repos.getBranch({
      owner: params.owner,
      repo: params.repo,
      branch: params.branch,
    });

    const { data: tree } = await octokit.rest.git.getTree({
      owner: params.owner,
      repo: params.repo,
      tree_sha: branchInfo.commit.commit.tree.sha,
      recursive: '1',
    });

    const dirs: string[] = [];
    const files: Array<{ path: string; sha: string; size: number }> = [];

    for (const item of tree.tree) {
      if (!item.path || !item.sha) continue;
      if (item.type === 'tree') {
        dirs.push(item.path);
      } else if (item.type === 'blob') {
        files.push({
          path: item.path,
          sha: item.sha,
          size: Number(item.size ?? 0),
        });
      }
    }

    dirs.sort((a, b) => a.localeCompare(b));
    return {
      branchSha: branchInfo.commit.sha,
      dirs,
      files,
      truncated: Boolean(tree.truncated),
    };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404 || status === 409) {
      return { branchSha: '', dirs: [], files: [], truncated: false };
    }
    throw err;
  }
}

/**
 * Retrieves raw bytes of a repository file safely within serverless payload bounds.
 */
export async function getRepoRawFile(params: {
  owner: string;
  repo: string;
  ref?: string;
  path: string;
}): Promise<{
  buffer: Buffer;
  name: string;
  size: number;
  sha: string;
  previewMime: string | null;
}> {
  const octokit = await getInstallationOctokit();
  const authRepo = await assertRepoAuthorized(octokit, params.owner, params.repo);
  const targetRef = params.ref || authRepo.defaultBranch;
  const cleanPath = normalizeRepoRelativePath(params.path);

  if (!isValidRepoPath(cleanPath)) {
    throw new HttpError(400, 'INVALID_REPO_PATH', 'Invalid repository file path.');
  }

  const { data } = await octokit.rest.repos.getContent({
    owner: params.owner,
    repo: params.repo,
    path: cleanPath,
    ref: targetRef,
  });

  if (Array.isArray(data) || data.type !== 'file') {
    throw new HttpError(400, 'NOT_A_FILE', 'Target path is not a downloadable file.');
  }

  const declaredSize = Number(data.size ?? 0);
  if (declaredSize > MAX_GITHUB_UPLOAD_REQUEST_BYTES) {
    throw new HttpError(
      413,
      'FILE_TOO_LARGE_FOR_PROXY',
      'File exceeds the 4 MB serverless proxy limit. Download directly via GitHub.',
    );
  }

  let buffer: Buffer;
  if ('content' in data && data.content) {
    buffer = Buffer.from(data.content, 'base64');
  } else {
    const { data: blob } = await octokit.rest.git.getBlob({
      owner: params.owner,
      repo: params.repo,
      file_sha: data.sha,
    });
    buffer = Buffer.from(blob.content, 'base64');
  }

  const ext = data.name.split('.').pop()?.toLowerCase() ?? '';
  const previewMime = GITHUB_SAFE_INLINE_PREVIEW_MIMES[ext] ?? null;

  return {
    buffer,
    name: data.name,
    size: buffer.length,
    sha: data.sha,
    previewMime,
  };
}

export interface UploadRepoFileItem {
  path: string;
  buffer: Buffer;
  duplicateStrategy: 'fail' | 'replace' | 'rename' | 'skip';
  existingSha?: string;
}

/**
 * Uploads one or more text/binary files from the browser into a repository branch.
 * - Single-file upload/replace uses the GitHub Contents API.
 * - Multi-file or folder upload creates a single atomic commit via the Git Database API.
 */
export async function uploadFilesToRepo(params: {
  userId: string;
  owner: string;
  repo: string;
  branch: string;
  expectedBaseSha: string;
  message: string;
  description?: string;
  items: UploadRepoFileItem[];
}) {
  const octokit = await getInstallationOctokit();
  await assertRepoAuthorized(octokit, params.owner, params.repo);

  const normalizedItems = params.items.map((item) => ({
    ...item,
    path: normalizeRepoRelativePath(item.path),
  }));

  const validation = validateGitHubUploadBatch({
    branch: params.branch,
    message: params.message,
    files: normalizedItems.map((i) => ({ path: i.path, sizeBytes: i.buffer.length })),
  });
  if (!validation.ok) {
    throw new HttpError(400, 'UPLOAD_VALIDATION_FAILED', validation.reason);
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
      action: 'github.upload_conflict',
      targetType: 'repository',
      targetId: `${params.owner}/${params.repo}`,
      status: 'rejected',
      error: `Expected ${params.expectedBaseSha}, remote is at ${currentSha}`,
    });
    throw new HttpError(
      409,
      'COMMIT_CONFLICT',
      `Branch "${params.branch}" advanced remotely (${currentSha.slice(0, 7)}). Refresh the repository before uploading.`,
    );
  }

  const { data: baseCommit } = await octokit.rest.git.getCommit({
    owner: params.owner,
    repo: params.repo,
    commit_sha: currentSha,
  });

  const { data: existingTree } = await octokit.rest.git.getTree({
    owner: params.owner,
    repo: params.repo,
    tree_sha: baseCommit.tree.sha,
    recursive: '1',
  });

  const existingByLower = new Map<string, { path: string; sha: string }>();
  const existingPathSet = new Set<string>();
  for (const entry of existingTree.tree) {
    if (entry.type === 'blob' && entry.path && entry.sha) {
      const lower = entry.path.toLowerCase();
      existingByLower.set(lower, { path: entry.path, sha: entry.sha });
      existingPathSet.add(lower);
    }
  }

  const resolvedOps: Array<{
    path: string;
    buffer: Buffer;
    existingSha?: string;
    checksumSha256: string;
    changeType: 'added' | 'modified';
  }> = [];
  const skippedPaths: string[] = [];
  const conflicts: string[] = [];

  for (const item of normalizedItems) {
    const existing = existingByLower.get(item.path.toLowerCase());
    let targetPath = item.path;
    let existingSha: string | undefined;
    let changeType: 'added' | 'modified' = 'added';

    if (existing) {
      if (item.duplicateStrategy === 'skip') {
        skippedPaths.push(item.path);
        continue;
      } else if (item.duplicateStrategy === 'fail') {
        conflicts.push(item.path);
        continue;
      } else if (item.duplicateStrategy === 'rename') {
        targetPath = resolveDuplicateRepoPath(item.path, existingPathSet);
        existingPathSet.add(targetPath.toLowerCase());
      } else if (item.duplicateStrategy === 'replace') {
        if (item.existingSha && item.existingSha !== existing.sha) {
          throw new HttpError(
            409,
            'COMMIT_CONFLICT',
            `File "${item.path}" changed remotely since selection. Refresh and confirm replacement.`,
          );
        }
        targetPath = existing.path;
        existingSha = existing.sha;
        changeType = 'modified';
      }
    } else {
      existingPathSet.add(targetPath.toLowerCase());
    }

    const checksumSha256 = crypto.createHash('sha256').update(item.buffer).digest('hex');
    resolvedOps.push({
      path: targetPath,
      buffer: item.buffer,
      existingSha,
      checksumSha256,
      changeType,
    });
  }

  if (conflicts.length > 0) {
    throw new HttpError(
      409,
      'DUPLICATE_FILE',
      `Destination file(s) already exist: ${conflicts.join(', ')}. Choose Replace, Rename, or Skip.`,
    );
  }

  if (resolvedOps.length === 0) {
    return {
      sha: currentSha,
      message: 'No files committed (all selected files were skipped).',
      htmlUrl: `https://github.com/${params.owner}/${params.repo}/tree/${encodeURIComponent(params.branch)}`,
      filesCommitted: [] as Array<{ path: string; changeType: 'added' | 'modified'; checksumSha256: string; sizeBytes: number }>,
      skippedPaths,
    };
  }

  const fullMessage = params.description?.trim()
    ? `${params.message.trim()}\n\n${params.description.trim()}`
    : params.message.trim();

  let commitSha: string;
  let commitHtmlUrl: string;

  if (resolvedOps.length === 1) {
    const single = resolvedOps[0]!;
    const { data: result } = await octokit.rest.repos.createOrUpdateFileContents({
      owner: params.owner,
      repo: params.repo,
      path: single.path,
      message: fullMessage,
      content: single.buffer.toString('base64'),
      branch: params.branch,
      ...(single.existingSha ? { sha: single.existingSha } : {}),
    });
    commitSha = result.commit.sha ?? currentSha;
    commitHtmlUrl =
      result.commit.html_url ??
      `https://github.com/${params.owner}/${params.repo}/commit/${commitSha}`;
  } else {
    const treeEntries: Array<{
      path: string;
      mode: '100644';
      type: 'blob';
      sha: string;
    }> = [];

    for (const op of resolvedOps) {
      const { data: blob } = await octokit.rest.git.createBlob({
        owner: params.owner,
        repo: params.repo,
        content: op.buffer.toString('base64'),
        encoding: 'base64',
      });
      treeEntries.push({
        path: op.path,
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
      message: fullMessage,
      tree: newTree.sha,
      parents: [currentSha],
    });

    await octokit.rest.git.updateRef({
      owner: params.owner,
      repo: params.repo,
      ref: `heads/${params.branch}`,
      sha: newCommit.sha,
      force: false,
    });

    commitSha = newCommit.sha;
    commitHtmlUrl = `https://github.com/${params.owner}/${params.repo}/commit/${newCommit.sha}`;
  }

  await recordAuditEvent({
    userId: params.userId,
    action: 'github.files_uploaded',
    targetType: 'repository',
    targetId: `${params.owner}/${params.repo}`,
    status: 'succeeded',
    metadata: {
      branch: params.branch,
      commitSha,
      fileCount: resolvedOps.length,
      skippedCount: skippedPaths.length,
    },
  });

  return {
    sha: commitSha,
    message: fullMessage,
    htmlUrl: commitHtmlUrl,
    filesCommitted: resolvedOps.map((op) => ({
      path: op.path,
      changeType: op.changeType,
      checksumSha256: op.checksumSha256,
      sizeBytes: op.buffer.length,
    })),
    skippedPaths,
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
  description?: string;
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

  const needsTreeLookup = params.changes.some(
    (c) =>
      c.action === 'copy' ||
      c.action === 'delete_folder' ||
      c.action === 'rename_folder' ||
      (c.action === 'rename' && c.content === undefined),
  );

  const blobMap = new Map<string, { sha: string; mode: '100644' | '100755' | '120000' }>();
  if (needsTreeLookup) {
    const { data: treeData } = await octokit.rest.git.getTree({
      owner: params.owner,
      repo: params.repo,
      tree_sha: baseCommit.tree.sha,
      recursive: '1',
    });
    for (const item of treeData.tree) {
      if (item.type === 'blob' && item.path && item.sha) {
        blobMap.set(item.path, {
          sha: item.sha,
          mode: (item.mode as '100644' | '100755' | '120000') ?? '100644',
        });
      }
    }
  }

  const treeEntries: Array<{
    path: string;
    mode: '100644' | '100755' | '120000';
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

    if (change.action === 'delete_folder') {
      const prefix = `${normalizeRepoRelativePath(change.path)}/`;
      let matched = 0;
      for (const [blobPath] of blobMap.entries()) {
        if (blobPath.startsWith(prefix)) {
          treeEntries.push({ path: blobPath, mode: '100644', type: 'blob', sha: null });
          matched++;
        }
      }
      if (matched === 0) {
        throw new HttpError(404, 'FOLDER_NOT_FOUND', `No files found inside "${change.path}".`);
      }
      continue;
    }

    if (change.action === 'rename_folder' && change.previousPath) {
      const oldPrefix = `${normalizeRepoRelativePath(change.previousPath)}/`;
      const newPrefix = `${normalizeRepoRelativePath(change.path)}/`;
      let matched = 0;
      for (const [blobPath, info] of blobMap.entries()) {
        if (blobPath.startsWith(oldPrefix)) {
          const suffix = blobPath.slice(oldPrefix.length);
          treeEntries.push({ path: blobPath, mode: '100644', type: 'blob', sha: null });
          treeEntries.push({ path: `${newPrefix}${suffix}`, mode: info.mode, type: 'blob', sha: info.sha });
          matched++;
        }
      }
      if (matched === 0) {
        throw new HttpError(404, 'FOLDER_NOT_FOUND', `No files found inside "${change.previousPath}".`);
      }
      continue;
    }

    if (change.action === 'copy' && change.sourcePath) {
      const src = blobMap.get(normalizeRepoRelativePath(change.sourcePath));
      if (!src) {
        throw new HttpError(404, 'SOURCE_FILE_NOT_FOUND', `Source file "${change.sourcePath}" not found.`);
      }
      treeEntries.push({
        path: normalizeRepoRelativePath(change.path),
        mode: src.mode,
        type: 'blob',
        sha: src.sha,
      });
      continue;
    }

    if (change.action === 'rename' && change.previousPath) {
      const prevClean = normalizeRepoRelativePath(change.previousPath);
      treeEntries.push({
        path: prevClean,
        mode: '100644',
        type: 'blob',
        sha: null,
      });
      if (change.content === undefined) {
        const existingBlob = blobMap.get(prevClean);
        if (!existingBlob) {
          throw new HttpError(404, 'SOURCE_FILE_NOT_FOUND', `Source file "${prevClean}" not found.`);
        }
        treeEntries.push({
          path: normalizeRepoRelativePath(change.path),
          mode: existingBlob.mode,
          type: 'blob',
          sha: existingBlob.sha,
        });
        continue;
      }
    }

    const base64Content =
      change.encoding === 'base64'
        ? (change.content ?? '')
        : Buffer.from(change.content ?? '', 'utf8').toString('base64');

    const { data: blob } = await octokit.rest.git.createBlob({
      owner: params.owner,
      repo: params.repo,
      content: base64Content,
      encoding: 'base64',
    });

    treeEntries.push({
      path: normalizeRepoRelativePath(change.path),
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    });
  }

  const fullMessage = params.description?.trim()
    ? `${params.message.trim()}\n\n${params.description.trim()}`
    : params.message.trim();

  const { data: newTree } = await octokit.rest.git.createTree({
    owner: params.owner,
    repo: params.repo,
    base_tree: baseCommit.tree.sha,
    tree: treeEntries,
  });

  const { data: newCommit } = await octokit.rest.git.createCommit({
    owner: params.owner,
    repo: params.repo,
    message: fullMessage,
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
    filesCommitted: treeEntries.length,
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
