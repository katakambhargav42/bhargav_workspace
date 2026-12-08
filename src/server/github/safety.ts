import {
  DEFAULT_PROTECTED_BRANCHES,
  GITHUB_ALLOWED_UPLOAD_EXTENSIONS,
  GITHUB_BINARY_EXTENSIONS,
  MAX_COMMIT_TOTAL_BYTES,
  MAX_EDITOR_FILE_BYTES,
  MAX_GITHUB_SINGLE_FILE_BYTES,
  MAX_GITHUB_UPLOAD_FILE_COUNT,
  MAX_GITHUB_UPLOAD_REQUEST_BYTES,
  SENSITIVE_COMMIT_PATHS,
} from '@/lib/constants';

export interface StagedFileChange {
  path: string;
  action: 'upsert' | 'delete' | 'rename' | 'copy' | 'delete_folder' | 'rename_folder';
  content?: string;
  encoding?: 'utf8' | 'base64';
  previousPath?: string;
  sourcePath?: string;
}

const SAFE_ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);

export function isValidRepoPath(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0')
  ) {
    return false;
  }
  const segments = trimmed.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..' || seg === '.git')) {
    return false;
  }
  return true;
}

export function normalizeRepoRelativePath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');
}

export function isSensitiveCommitPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const baseName = lower.split('/').pop() ?? lower;

  if (SAFE_ENV_TEMPLATES.has(baseName)) {
    return false;
  }

  for (const pattern of SENSITIVE_COMMIT_PATHS) {
    if (pattern.endsWith('/')) {
      if (lower.startsWith(pattern) || lower.includes(`/${pattern}`)) return true;
    } else if (pattern.startsWith('.')) {
      if (baseName === pattern || baseName.endsWith(pattern) || baseName.startsWith('.env.')) {
        return true;
      }
    } else if (baseName === pattern) {
      return true;
    }
  }
  return false;
}

export function isAllowedGitHubUploadFilename(filePath: string): {
  allowed: boolean;
  reason?: string;
} {
  const normalized = normalizeRepoRelativePath(filePath);
  if (!isValidRepoPath(normalized)) {
    return { allowed: false, reason: `Invalid repository path: "${filePath}".` };
  }
  if (isSensitiveCommitPath(normalized)) {
    return {
      allowed: false,
      reason: `Security-sensitive path "${normalized}" (.env, private keys, or workflow files) cannot be uploaded.`,
    };
  }
  const baseName = normalized.split('/').pop() ?? '';
  const lower = baseName.toLowerCase();

  // Extensionless safe text/config files or dotfiles explicitly supported
  if (
    lower === 'readme' ||
    lower === 'license' ||
    lower === 'makefile' ||
    lower === 'dockerfile' ||
    lower === '.gitignore' ||
    lower === '.gitkeep' ||
    lower === '.env.example' ||
    lower === '.env.sample' ||
    lower === '.env.template'
  ) {
    return { allowed: true };
  }

  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === lower.length - 1) {
    return {
      allowed: false,
      reason: `File "${baseName}" has no supported extension.`,
    };
  }

  const ext = lower.slice(dotIdx + 1);
  if (!GITHUB_ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    return {
      allowed: false,
      reason: `File extension ".${ext}" is not in the supported upload allowlist.`,
    };
  }

  return { allowed: true };
}

export function isBinaryFilename(filePath: string): boolean {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  return GITHUB_BINARY_EXTENSIONS.has(ext);
}

export function isProtectedBranch(
  branchName: string,
  extraProtected: readonly string[] = [],
): boolean {
  const normalized = branchName.trim().toLowerCase();
  if (!normalized) return true;
  const combined = new Set([
    ...DEFAULT_PROTECTED_BRANCHES.map((b) => b.toLowerCase()),
    ...extraProtected.map((b) => b.trim().toLowerCase()).filter(Boolean),
  ]);
  return combined.has(normalized);
}

export function resolveDuplicateRepoPath(
  desiredPath: string,
  existingPaths: Set<string>,
): string {
  const clean = normalizeRepoRelativePath(desiredPath);
  if (!existingPaths.has(clean.toLowerCase())) {
    return clean;
  }

  const slashIdx = clean.lastIndexOf('/');
  const dir = slashIdx >= 0 ? clean.slice(0, slashIdx + 1) : '';
  const fileName = slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean;
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';

  for (let i = 1; i <= 999; i++) {
    const candidate = `${dir}${base} (${i})${ext}`;
    if (!existingPaths.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${dir}${base}-${Date.now()}${ext}`;
}

export function validateGitHubUploadBatch(params: {
  branch: string;
  message: string;
  files: Array<{ path: string; sizeBytes: number }>;
  protectedBranches?: string[];
}): { ok: true; totalBytes: number } | { ok: false; reason: string } {
  const branch = params.branch.trim();
  if (!branch) return { ok: false, reason: 'Target branch is required.' };
  if (isProtectedBranch(branch, params.protectedBranches)) {
    return {
      ok: false,
      reason: `Direct uploads to protected branch "${branch}" are blocked. Create or switch to a feature branch first.`,
    };
  }
  const msg = params.message.trim();
  if (!msg || msg.length > 500) {
    return { ok: false, reason: 'Commit message must be between 1 and 500 characters.' };
  }
  if (params.files.length === 0) {
    return { ok: false, reason: 'Select at least one file to upload.' };
  }
  if (params.files.length > MAX_GITHUB_UPLOAD_FILE_COUNT) {
    return {
      ok: false,
      reason: `Batch cannot exceed ${MAX_GITHUB_UPLOAD_FILE_COUNT} files per request.`,
    };
  }

  let totalBytes = 0;
  for (const file of params.files) {
    const allowed = isAllowedGitHubUploadFilename(file.path);
    if (!allowed.allowed) {
      return { ok: false, reason: allowed.reason ?? 'Invalid file.' };
    }
    if (!Number.isFinite(file.sizeBytes) || file.sizeBytes < 0) {
      return { ok: false, reason: `Invalid file size for "${file.path}".` };
    }
    if (file.sizeBytes > MAX_GITHUB_SINGLE_FILE_BYTES) {
      return {
        ok: false,
        reason: `"${file.path}" exceeds the ${Math.round(MAX_GITHUB_SINGLE_FILE_BYTES / (1024 * 1024) * 10) / 10} MB single-file serverless upload limit.`,
      };
    }
    totalBytes += file.sizeBytes;
  }

  if (totalBytes > MAX_GITHUB_UPLOAD_REQUEST_BYTES) {
    return {
      ok: false,
      reason: `Total upload batch exceeds the ${Math.round(MAX_GITHUB_UPLOAD_REQUEST_BYTES / (1024 * 1024))} MB Vercel request payload limit.`,
    };
  }

  return { ok: true, totalBytes };
}

export function validateCommitPlan(params: {
  branch: string;
  message: string;
  changes: StagedFileChange[];
  protectedBranches?: string[];
}): { ok: true } | { ok: false; reason: string } {
  const branch = params.branch.trim();
  if (!branch) {
    return { ok: false, reason: 'Target branch is required.' };
  }

  if (isProtectedBranch(branch, params.protectedBranches)) {
    return {
      ok: false,
      reason: `Direct commits to protected branch "${branch}" are blocked. Create or switch to a feature branch and open a pull request.`,
    };
  }

  const msg = params.message.trim();
  if (!msg || msg.length > 500) {
    return { ok: false, reason: 'Commit message must be between 1 and 500 characters.' };
  }

  if (params.changes.length === 0) {
    return { ok: false, reason: 'Stage at least one file change before committing.' };
  }

  if (params.changes.length > 50) {
    return { ok: false, reason: 'A single workspace commit may include at most 50 files.' };
  }

  let totalBytes = 0;
  for (const change of params.changes) {
    if (!isValidRepoPath(change.path)) {
      return { ok: false, reason: `Invalid repository path: "${change.path}".` };
    }
    if (change.action === 'rename' && (!change.previousPath || !isValidRepoPath(change.previousPath))) {
      return { ok: false, reason: 'Rename operations require a valid previousPath.' };
    }
    if (change.action === 'rename_folder' && (!change.previousPath || !isValidRepoPath(change.previousPath))) {
      return { ok: false, reason: 'Folder rename/move requires a valid previousPath.' };
    }
    if (change.action === 'copy' && (!change.sourcePath || !isValidRepoPath(change.sourcePath))) {
      return { ok: false, reason: 'Copy operations require a valid sourcePath.' };
    }
    if (
      isSensitiveCommitPath(change.path) ||
      (change.previousPath && isSensitiveCommitPath(change.previousPath)) ||
      (change.sourcePath && isSensitiveCommitPath(change.sourcePath))
    ) {
      return {
        ok: false,
        reason: `Security-sensitive path "${change.path}" (.env, private keys, or workflow files) cannot be modified from the workspace.`,
      };
    }

    if (change.action === 'upsert') {
      const byteLen =
        change.encoding === 'base64'
          ? Math.floor(((change.content ?? '').length * 3) / 4)
          : Buffer.byteLength(change.content ?? '', 'utf8');
      const maxSingle = change.encoding === 'base64' ? MAX_GITHUB_SINGLE_FILE_BYTES : MAX_EDITOR_FILE_BYTES;
      if (byteLen > maxSingle) {
        return {
          ok: false,
          reason: `File "${change.path}" exceeds ${Math.round(maxSingle / 1024)} KB limit.`,
        };
      }
      totalBytes += byteLen;
    }
  }

  if (totalBytes > MAX_COMMIT_TOTAL_BYTES) {
    return {
      ok: false,
      reason: `Total commit payload exceeds ${MAX_COMMIT_TOTAL_BYTES / (1024 * 1024)} MB limit.`,
    };
  }

  return { ok: true };
}

export function detectLfsPointer(text: string): boolean {
  return text.startsWith('version https://git-lfs.github.com/spec/v1\n');
}

export function isLikelyBinaryBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}
