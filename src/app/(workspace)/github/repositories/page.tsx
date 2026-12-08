import { isGitHubConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { RepoList } from '@/features/github/repo-list';

export const dynamic = 'force-dynamic';

export default async function GitHubRepositoriesPage() {
  await requireAuth();
  return <RepoList githubConfigured={isGitHubConfigured(parseEnv())} />;
}
