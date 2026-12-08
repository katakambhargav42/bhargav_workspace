import { isGitHubConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { RepoBrowser } from '@/features/github/repo-browser';

export const dynamic = 'force-dynamic';

export default async function RepoPullRequestsPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  await requireAuth();
  const { owner, repo } = await params;
  return (
    <RepoBrowser
      owner={owner}
      repo={repo}
      initialTab="pull-requests"
      githubConfigured={isGitHubConfigured(parseEnv())}
    />
  );
}
