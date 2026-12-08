import { describe, expect, it } from 'vitest';
import {
  detectLfsPointer,
  isLikelyBinaryBuffer,
  isProtectedBranch,
  isSensitiveCommitPath,
  isValidRepoPath,
  validateCommitPlan,
} from '@/server/github/safety';

describe('GitHub path and branch safety', () => {
  it('rejects invalid and traversal repository paths', () => {
    expect(isValidRepoPath('src/app/page.tsx')).toBe(true);
    expect(isValidRepoPath('../secret')).toBe(false);
    expect(isValidRepoPath('/leading/slash.ts')).toBe(false);
    expect(isValidRepoPath('.git/config')).toBe(false);
  });

  it('blocks sensitive secrets and workflow files by default', () => {
    expect(isSensitiveCommitPath('.env')).toBe(true);
    expect(isSensitiveCommitPath('apps/web/.env.local')).toBe(true);
    expect(isSensitiveCommitPath('certs/private.pem')).toBe(true);
    expect(isSensitiveCommitPath('.github/workflows/deploy.yml')).toBe(true);
    expect(isSensitiveCommitPath('src/components/Button.tsx')).toBe(false);
  });

  it('protects default production branches', () => {
    expect(isProtectedBranch('main')).toBe(true);
    expect(isProtectedBranch('MASTER')).toBe(true);
    expect(isProtectedBranch('production')).toBe(true);
    expect(isProtectedBranch('feat/notes')).toBe(false);
  });

  it('validates commit plans and blocks unsafe mutations', () => {
    const protectedRes = validateCommitPlan({
      branch: 'main',
      message: 'chore: edit main directly',
      changes: [{ path: 'README.md', action: 'upsert', content: 'hi' }],
    });
    expect(protectedRes.ok).toBe(false);

    const secretRes = validateCommitPlan({
      branch: 'feat/test',
      message: 'add env',
      changes: [{ path: '.env.local', action: 'upsert', content: 'SECRET=1' }],
    });
    expect(secretRes.ok).toBe(false);

    const validRes = validateCommitPlan({
      branch: 'feat/docs',
      message: 'docs: update readme',
      changes: [{ path: 'README.md', action: 'upsert', content: '# Workspace\n' }],
    });
    expect(validRes.ok).toBe(true);
  });

  it('detects LFS pointers and binary buffers', () => {
    expect(
      detectLfsPointer('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n'),
    ).toBe(true);
    expect(isLikelyBinaryBuffer(Buffer.from([0x48, 0x65, 0x00, 0x6f]))).toBe(true);
    expect(isLikelyBinaryBuffer(Buffer.from('plain utf8 text', 'utf8'))).toBe(false);
  });
});
