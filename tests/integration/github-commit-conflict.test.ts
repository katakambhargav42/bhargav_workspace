import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDbClient, setDbClientForTests } from '@/server/db/client';

const mockGetBranch = vi.fn();
const mockListRepos = vi.fn();

vi.mock('@/server/github/client', () => ({
  getInstallationOctokit: async () => ({
    paginate: async () => mockListRepos(),
    rest: {
      apps: {
        listReposAccessibleToInstallation: {},
      },
      repos: {
        getBranch: mockGetBranch,
      },
    },
  }),
  assertRepoAuthorized: async (octokit: { paginate: () => Promise<Array<{ full_name: string }>> }, owner: string, repo: string) => {
    const repos = await octokit.paginate();
    const match = repos.find((r) => r.full_name.toLowerCase() === `${owner}/${repo}`.toLowerCase());
    if (!match) {
      const { HttpError } = await import('@/server/security/http');
      throw new HttpError(403, 'REPO_NOT_AUTHORIZED', 'Not authorized');
    }
    return match;
  },
}));

describe('GitHub commit conflict and authorization handling', () => {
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
});
