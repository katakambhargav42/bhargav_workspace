import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDbClient, setDbClientForTests } from '@/server/db/client';

const mockGetBranch = vi.fn();
const mockListRepos = vi.fn();
const mockCreateOrUpdateFileContents = vi.fn();
const mockGetCommit = vi.fn();
const mockGetTree = vi.fn();
const mockCreateBlob = vi.fn();
const mockCreateTree = vi.fn();
const mockCreateCommit = vi.fn();
const mockUpdateRef = vi.fn();

vi.mock('@/server/github/client', () => ({
  getInstallationOctokit: async () => ({
    paginate: async () => mockListRepos(),
    rest: {
      apps: {
        listReposAccessibleToInstallation: {},
      },
      repos: {
        getBranch: mockGetBranch,
        createOrUpdateFileContents: mockCreateOrUpdateFileContents,
      },
      git: {
        getCommit: mockGetCommit,
        getTree: mockGetTree,
        createBlob: mockCreateBlob,
        createTree: mockCreateTree,
        createCommit: mockCreateCommit,
        updateRef: mockUpdateRef,
      },
    },
  }),
  assertRepoAuthorized: async (
    octokit: { paginate: () => Promise<Array<{ full_name: string }>> },
    owner: string,
    repo: string,
  ) => {
    const repos = await octokit.paginate();
    const match = repos.find(
      (r) => r.full_name.toLowerCase() === `${owner}/${repo}`.toLowerCase(),
    );
    if (!match) {
      const { HttpError } = await import('@/server/security/http');
      throw new HttpError(403, 'REPO_NOT_AUTHORIZED', 'Not authorized');
    }
    return match;
  },
}));

describe('GitHub commit, upload, binary integrity, and safety integration', () => {
  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const db = createTestDbClient(':memory:');
    setDbClientForTests(db);
    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO users (id, email, name, session_generation, storage_quota_bytes, max_upload_bytes, created_at, updated_at)
       VALUES ('u1', 'bhargav@example.com', 'Bhargav', 1, 1048576, 524288, ?, ?)`,
      [now, now],
    );
  });

  afterEach(() => {
    setDbClientForTests(null);
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('rejects unauthorized repositories', async () => {
    mockListRepos.mockResolvedValueOnce([{ id: 1, full_name: 'bhargav2006/allowed-repo' }]);
    const { commitStagedChanges } = await import('@/server/github/service');

    await expect(
      commitStagedChanges({
        userId: 'u1',
        owner: 'bhargav2006',
        repo: 'unauthorized-repo',
        branch: 'feat/test',
        expectedBaseSha: 'abc1234',
        message: 'test commit',
        changes: [{ path: 'README.md', action: 'upsert', content: '# hi' }],
      }),
    ).rejects.toMatchObject({ status: 403, code: 'REPO_NOT_AUTHORIZED' });
  });

  it('throws 409 COMMIT_CONFLICT when remote branch SHA diverged', async () => {
    mockListRepos.mockResolvedValueOnce([
      { id: 1, full_name: 'bhargav2006/bhargav-workspace', default_branch: 'main', private: true },
    ]);
    mockGetBranch.mockResolvedValueOnce({
      data: {
        protected: false,
        commit: { sha: '9999999remote' },
      },
    });

    const { commitStagedChanges } = await import('@/server/github/service');

    await expect(
      commitStagedChanges({
        userId: 'u1',
        owner: 'bhargav2006',
        repo: 'bhargav-workspace',
        branch: 'feat/studio',
        expectedBaseSha: '1111111stale',
        message: 'feat: edit file',
        changes: [{ path: 'docs/notes.md', action: 'upsert', content: 'updated' }],
      }),
    ).rejects.toMatchObject({ status: 409, code: 'COMMIT_CONFLICT' });
  });

  it('uploads a single binary PNG/PDF via Contents API without UTF-8 corruption', async () => {
    mockListRepos.mockResolvedValueOnce([
      { id: 1, full_name: 'bhargav2006/workspace-assets', default_branch: 'main', private: true },
    ]);
    mockGetBranch.mockResolvedValueOnce({
      data: { protected: false, commit: { sha: 'base-sha-1' } },
    });
    mockGetCommit.mockResolvedValueOnce({
      data: { sha: 'base-sha-1', tree: { sha: 'tree-sha-1' } },
    });
    mockGetTree.mockResolvedValueOnce({
      data: { tree: [{ path: 'README.md', type: 'blob', sha: 'readme-blob' }] },
    });
    mockCreateOrUpdateFileContents.mockResolvedValueOnce({
      data: {
        commit: {
          sha: 'new-commit-bin-1',
          html_url: 'https://github.com/bhargav2006/workspace-assets/commit/new-commit-bin-1',
        },
      },
    });

    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0xff, 0xd9,
    ]);
    const expectedChecksum = crypto.createHash('sha256').update(pngBytes).digest('hex');

    const { uploadFilesToRepo } = await import('@/server/github/service');
    const result = await uploadFilesToRepo({
      userId: 'u1',
      owner: 'bhargav2006',
      repo: 'workspace-assets',
      branch: 'feat/assets',
      expectedBaseSha: 'base-sha-1',
      message: 'Upload PNG icon',
      items: [
        {
          path: 'assets/icons/logo.png',
          buffer: pngBytes,
          duplicateStrategy: 'fail',
        },
      ],
    });

    expect(result.sha).toBe('new-commit-bin-1');
    expect(result.filesCommitted[0]).toMatchObject({
      path: 'assets/icons/logo.png',
      changeType: 'added',
      checksumSha256: expectedChecksum,
      sizeBytes: pngBytes.length,
    });

    const contentsCall = mockCreateOrUpdateFileContents.mock.calls[0]![0] as {
      content: string;
      path: string;
    };
    expect(contentsCall.path).toBe('assets/icons/logo.png');
    expect(Buffer.from(contentsCall.content, 'base64').equals(pngBytes)).toBe(true);
  });

  it('commits multi-file nested folder upload in one atomic Git Database commit', async () => {
    mockListRepos.mockResolvedValueOnce([
      { id: 1, full_name: 'bhargav2006/workspace-assets', default_branch: 'main', private: true },
    ]);
    mockGetBranch.mockResolvedValueOnce({
      data: { protected: false, commit: { sha: 'base-sha-2' } },
    });
    mockGetCommit.mockResolvedValueOnce({
      data: { sha: 'base-sha-2', tree: { sha: 'tree-sha-2' } },
    });
    mockGetTree.mockResolvedValueOnce({
      data: {
        tree: [{ path: 'docs/existing.pdf', type: 'blob', sha: 'existing-pdf-sha' }],
      },
    });
    mockCreateBlob
      .mockResolvedValueOnce({ data: { sha: 'blob-sha-1' } })
      .mockResolvedValueOnce({ data: { sha: 'blob-sha-2' } });
    mockCreateTree.mockResolvedValueOnce({ data: { sha: 'new-tree-2' } });
    mockCreateCommit.mockResolvedValueOnce({ data: { sha: 'atomic-commit-2' } });
    mockUpdateRef.mockResolvedValueOnce({ data: {} });

    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'utf8');
    const txtBytes = Buffer.from('# Nested Doc\n', 'utf8');

    const { uploadFilesToRepo } = await import('@/server/github/service');
    const result = await uploadFilesToRepo({
      userId: 'u1',
      owner: 'bhargav2006',
      repo: 'workspace-assets',
      branch: 'feat/docs',
      expectedBaseSha: 'base-sha-2',
      message: 'Upload docs bundle',
      description: 'Atomic multi-file upload',
      items: [
        { path: 'docs/existing.pdf', buffer: pdfBytes, duplicateStrategy: 'rename' },
        { path: 'docs/guides/intro.md', buffer: txtBytes, duplicateStrategy: 'fail' },
      ],
    });

    expect(mockCreateOrUpdateFileContents).not.toHaveBeenCalled();
    expect(mockCreateBlob).toHaveBeenCalledTimes(2);
    expect(mockCreateCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Upload docs bundle\n\nAtomic multi-file upload',
        parents: ['base-sha-2'],
      }),
    );
    expect(mockUpdateRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: 'heads/feat/docs',
        sha: 'atomic-commit-2',
        force: false,
      }),
    );
    expect(result.filesCommitted.map((f) => f.path)).toEqual([
      'docs/existing (1).pdf',
      'docs/guides/intro.md',
    ]);
  });

  it('rejects duplicate files when strategy is fail and prevents direct uploads to protected branches', async () => {
    mockListRepos.mockResolvedValue([
      { id: 1, full_name: 'bhargav2006/workspace-assets', default_branch: 'main', private: false },
    ]);

    const { uploadFilesToRepo } = await import('@/server/github/service');

    // Protected branch check runs before Octokit mutations
    await expect(
      uploadFilesToRepo({
        userId: 'u1',
        owner: 'bhargav2006',
        repo: 'workspace-assets',
        branch: 'main',
        expectedBaseSha: 'base-sha-3',
        message: 'Attempt direct upload to main',
        items: [{ path: 'notes.txt', buffer: Buffer.from('hi'), duplicateStrategy: 'fail' }],
      }),
    ).rejects.toMatchObject({ status: 400, code: 'UPLOAD_VALIDATION_FAILED' });

    mockGetBranch.mockResolvedValueOnce({
      data: { protected: false, commit: { sha: 'base-sha-3' } },
    });
    mockGetCommit.mockResolvedValueOnce({
      data: { sha: 'base-sha-3', tree: { sha: 'tree-sha-3' } },
    });
    mockGetTree.mockResolvedValueOnce({
      data: { tree: [{ path: 'README.md', type: 'blob', sha: 'readme-sha' }] },
    });

    await expect(
      uploadFilesToRepo({
        userId: 'u1',
        owner: 'bhargav2006',
        repo: 'workspace-assets',
        branch: 'feat/check-dup',
        expectedBaseSha: 'base-sha-3',
        message: 'Add README',
        items: [
          { path: 'README.md', buffer: Buffer.from('# New'), duplicateStrategy: 'fail' },
        ],
      }),
    ).rejects.toMatchObject({ status: 409, code: 'DUPLICATE_FILE' });
  });

  it('supports atomic file copy, rename, and folder rename/delete without re-uploading binary blobs', async () => {
    mockListRepos.mockResolvedValueOnce([
      { id: 1, full_name: 'bhargav2006/workspace-assets', default_branch: 'main', private: true },
    ]);
    mockGetBranch.mockResolvedValueOnce({
      data: { protected: false, commit: { sha: 'base-sha-4' } },
    });
    mockGetCommit.mockResolvedValueOnce({
      data: { sha: 'base-sha-4', tree: { sha: 'tree-sha-4' } },
    });
    mockGetTree.mockResolvedValueOnce({
      data: {
        tree: [
          { path: 'old-folder/diagram.png', type: 'blob', mode: '100644', sha: 'png-blob-sha' },
          { path: 'old-folder/nested/spec.pdf', type: 'blob', mode: '100644', sha: 'pdf-blob-sha' },
          { path: 'temp/obsolete.txt', type: 'blob', mode: '100644', sha: 'txt-blob-sha' },
          { path: 'LICENSE', type: 'blob', mode: '100644', sha: 'lic-blob-sha' },
        ],
      },
    });
    mockCreateTree.mockResolvedValueOnce({ data: { sha: 'tree-sha-5' } });
    mockCreateCommit.mockResolvedValueOnce({ data: { sha: 'commit-sha-5' } });
    mockUpdateRef.mockResolvedValueOnce({ data: {} });

    const { commitStagedChanges } = await import('@/server/github/service');
    const res = await commitStagedChanges({
      userId: 'u1',
      owner: 'bhargav2006',
      repo: 'workspace-assets',
      branch: 'feat/reorg',
      expectedBaseSha: 'base-sha-4',
      message: 'Reorganize assets folder',
      changes: [
        { path: 'assets', previousPath: 'old-folder', action: 'rename_folder' },
        { path: 'LICENSE.copy', sourcePath: 'LICENSE', action: 'copy' },
        { path: 'temp', action: 'delete_folder' },
      ],
    });

    expect(res.sha).toBe('commit-sha-5');
    expect(mockCreateBlob).not.toHaveBeenCalled();

    const createTreePayload = mockCreateTree.mock.calls[0]![0] as {
      tree: Array<{ path: string; sha: string | null }>;
    };
    expect(createTreePayload.tree).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'assets/diagram.png', sha: 'png-blob-sha' }),
        expect.objectContaining({ path: 'assets/nested/spec.pdf', sha: 'pdf-blob-sha' }),
        expect.objectContaining({ path: 'old-folder/diagram.png', sha: null }),
        expect.objectContaining({ path: 'old-folder/nested/spec.pdf', sha: null }),
        expect.objectContaining({ path: 'LICENSE.copy', sha: 'lic-blob-sha' }),
        expect.objectContaining({ path: 'temp/obsolete.txt', sha: null }),
      ]),
    );
  });
});
