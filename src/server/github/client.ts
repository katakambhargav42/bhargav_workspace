import { App, type Octokit } from 'octokit';
import { isGitHubConfigured, parseEnv } from '@/lib/env';
import { HttpError } from '@/server/security/http';

function decodeBase64PrivateKey(encoded: string): string {
  const trimmed = encoded.trim();
  if (trimmed.startsWith('-----BEGIN')) {
    return trimmed;
  }
  return Buffer.from(trimmed, 'base64').toString('utf8');
}

export async function getInstallationOctokit(): Promise<Octokit> {
  const env = parseEnv();
  if (!isGitHubConfigured(env)) {
    throw new HttpError(
      503,
      'GITHUB_UNCONFIGURED',
      'GitHub App credentials are not configured. Set GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, and GITHUB_APP_PRIVATE_KEY_BASE64.',
    );
  }

  const appId = env.GITHUB_APP_ID!;
  const installationId = Number(env.GITHUB_APP_INSTALLATION_ID!);
  if (!Number.isFinite(installationId) || installationId <= 0) {
    throw new HttpError(500, 'GITHUB_CONFIG_INVALID', 'GITHUB_APP_INSTALLATION_ID must be numeric.');
  }

  const privateKey = decodeBase64PrivateKey(env.GITHUB_APP_PRIVATE_KEY_BASE64!);
  const app = new App({
    appId,
    privateKey,
  });

  return await app.getInstallationOctokit(installationId);
}

/**
 * Verifies that the requested owner/repo is explicitly accessible to the installed GitHub App.
 */
export async function assertRepoAuthorized(
  octokit: Octokit,
  owner: string,
  repo: string,
): Promise<{
  id: number;
  fullName: string;
  defaultBranch: string;
  private: boolean;
}> {
  const targetFullName = `${owner}/${repo}`.toLowerCase();
  const repos = await octokit.paginate(octokit.rest.apps.listReposAccessibleToInstallation, {
    per_page: 100,
  });

  const match = repos.find((r) => r.full_name.toLowerCase() === targetFullName);
  if (!match) {
    throw new HttpError(
      403,
      'REPO_NOT_AUTHORIZED',
      `Repository ${owner}/${repo} is not installed on this GitHub App.`,
    );
  }

  return {
    id: Number(match.id),
    fullName: match.full_name,
    defaultBranch: match.default_branch,
    private: match.private,
  };
}
