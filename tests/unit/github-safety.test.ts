import { describe, expect, it } from 'vitest';
import {
  detectLfsPointer,
  isAllowedGitHubUploadFilename,
  isBinaryFilename,
  isLikelyBinaryBuffer,
  isProtectedBranch,
  isSensitiveCommitPath,
  isValidRepoPath,
  normalizeRepoRelativePath,
  resolveDuplicateRepoPath,
  validateCommitPlan,
  validateGitHubUploadBatch,
} from '@/server/github/safety';

describe('GitHub path, upload, and branch safety', () => {
  it('rejects invalid and traversal repository paths', () => {
    expect(isValidRepoPath('src/app/page.tsx')).toBe(true);
    expect(isValidRepoPath('../secret')).toBe(false);
    expect(isValidRepoPath('docs/../.env')).toBe(false);
    expect(isValidRepoPath('/leading/slash.ts')).toBe(false);
    expect(isValidRepoPath('.git/config')).toBe(false);
    expect(normalizeRepoRelativePath('.\\docs\\guide.pdf')).toBe('docs/guide.pdf');
    expect(isValidRepoPath(normalizeRepoRelativePath('../escape.txt'))).toBe(false);
  });

  it('blocks sensitive secrets and workflow files while allowing safe env templates', () => {
    expect(isSensitiveCommitPath('.env')).toBe(true);
    expect(isSensitiveCommitPath('apps/web/.env.local')).toBe(true);
    expect(isSensitiveCommitPath('certs/private.pem')).toBe(true);
    expect(isSensitiveCommitPath('.github/workflows/deploy.yml')).toBe(true);
    expect(isSensitiveCommitPath('.env.example')).toBe(false);
    expect(isSensitiveCommitPath('config/.env.sample')).toBe(false);
    expect(isSensitiveCommitPath('.env.template')).toBe(false);
    expect(isSensitiveCommitPath('src/components/Button.tsx')).toBe(false);
  });

  it('classifies required upload text and binary file extensions and blocks executables', () => {
    const allowedText = [
      'index.html',
      'styles.css',
      'app.js',
      'main.ts',
      'Button.jsx',
      'Card.tsx',
      'package.json',
      'README.md',
      'notes.txt',
      'Main.java',
      'script.py',
      'lib.c',
      'engine.cpp',
    ];
    for (const name of allowedText) {
      expect(isAllowedGitHubUploadFilename(name).allowed).toBe(true);
      expect(isBinaryFilename(name)).toBe(false);
    }

    const allowedBinary = [
      'resume.pdf',
      'hero.png',
      'photo.jpg',
      'avatar.jpeg',
      'banner.webp',
      'favicon.ico',
      'report.docx',
      'budget.xlsx',
      'archive.zip',
    ];
    for (const name of allowedBinary) {
      expect(isAllowedGitHubUploadFilename(name).allowed).toBe(true);
      expect(isBinaryFilename(name)).toBe(true);
    }

    expect(isAllowedGitHubUploadFilename('payload.exe').allowed).toBe(false);
    expect(isAllowedGitHubUploadFilename('installer.bat').allowed).toBe(false);
    expect(isAllowedGitHubUploadFilename('script.ps1').allowed).toBe(false);
  });

  it('resolves duplicate repository paths according to chosen conflict strategy', () => {
    const existing = new Set(['docs/resume.pdf', 'docs/resume (1).pdf', 'readme.md']);
    expect(resolveDuplicateRepoPath('docs/resume.pdf', existing)).toBe('docs/resume (2).pdf');
    expect(resolveDuplicateRepoPath('README.md', existing)).toBe('README (1).md');
  });

  it('enforces serverless upload batch size and count limits cleanly', () => {
    const ok = validateGitHubUploadBatch({
      branch: 'feat/upload',
      message: 'Add files',
      files: [
        { path: 'docs/spec.pdf', sizeBytes: 512_000 },
        { path: 'src/index.ts', sizeBytes: 2_048 },
      ],
    });
    expect(ok.ok).toBe(true);

    const singleOversize = validateGitHubUploadBatch({
      branch: 'feat/upload',
      message: 'Add zip',
      files: [{ path: 'video/large.zip', sizeBytes: 3.8 * 1024 * 1024 }],
    });
    expect(singleOversize.ok).toBe(false);

    const batchOversize = validateGitHubUploadBatch({
      branch: 'feat/upload',
      message: 'Add zips',
      files: [
        { path: 'a.zip', sizeBytes: 2.5 * 1024 * 1024 },
        { path: 'b.zip', sizeBytes: 2.0 * 1024 * 1024 },
      ],
    });
    expect(batchOversize.ok).toBe(false);

    const blockedEnv = validateGitHubUploadBatch({
      branch: 'feat/upload',
      message: 'Add env',
      files: [{ path: '.env.local', sizeBytes: 64 }],
    });
    expect(blockedEnv.ok).toBe(false);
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
