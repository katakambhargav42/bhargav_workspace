import {
  DEFAULT_PROTECTED_BRANCHES,
  MAX_COMMIT_TOTAL_BYTES,
  MAX_EDITOR_FILE_BYTES,
  SENSITIVE_COMMIT_PATHS,
} from '@/lib/constants';

export interface StagedFileChange {
  path: string;
  action: 'upsert' | 'delete' | 'rename';
  content?: string;
  previousPath?: string;
}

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

export function isSensitiveCommitPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const baseName = lower.split('/').pop() ?? lower;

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
    if (isSensitiveCommitPath(change.path) || (change.previousPath && isSensitiveCommitPath(change.previousPath))) {
      return {
        ok: false,
        reason: `Security-sensitive path "${change.path}" (.env, private keys, or workflow files) cannot be modified from Code Studio.`,
      };
    }

    if (change.action === 'upsert' || change.action === 'rename') {
      const byteLen = Buffer.byteLength(change.content ?? '', 'utf8');
      if (byteLen > MAX_EDITOR_FILE_BYTES) {
        return {
          ok: false,
          reason: `File "${change.path}" exceeds ${MAX_EDITOR_FILE_BYTES / 1024} KB studio limit.`,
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
