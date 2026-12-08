'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Code2,
  ExternalLink,
  GitBranch,
  GitFork,
  Lock,
  Search,
  Star,
} from 'lucide-react';
import { IntegrationBanner } from '@/components/shared/integration-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { formatNumber, formatRelativeTime } from '@/lib/utils';
import type { RepoSummary } from '@/server/github/service';

interface RepoListProps {
  githubConfigured: boolean;
}

export function RepoList({ githubConfigured }: RepoListProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [favoritesOnly, setFavoritesOnly] = React.useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<{ items: RepoSummary[] }>({
    queryKey: ['github-repos'],
    enabled: githubConfigured,
    queryFn: async () => {
      const res = await fetch('/api/github/repos');
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(body.error?.message || 'Failed to load GitHub repositories');
      }
      return res.json();
    },
  });

  const toggleFavorite = async (repo: RepoSummary) => {
    await fetch(`/api/github/repos/${repo.owner}/${repo.name}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isFavorite: !repo.isFavorite }),
    });
    void queryClient.invalidateQueries({ queryKey: ['github-repos'] });
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.items ?? []).filter((repo) => {
      if (favoritesOnly && !repo.isFavorite) return false;
      if (!q) return true;
      return (
        repo.fullName.toLowerCase().includes(q) ||
        (repo.description ?? '').toLowerCase().includes(q) ||
        (repo.language ?? '').toLowerCase().includes(q)
      );
    });
  }, [data?.items, favoritesOnly, search]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            GitHub Repositories
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Repositories explicitly authorized for your private GitHub App installation.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/editor">
            <Code2 className="size-4" aria-hidden="true" />
            <span>Open Code Studio</span>
          </Link>
        </Button>
      </div>

      {!githubConfigured ? (
        <IntegrationBanner
          title="GitHub App Integration Not Configured"
          description="Install your private GitHub App on selected repositories and add its server-side credentials to browse files, branches, pull requests, issues, and Actions."
          missingVars={[
            'GITHUB_APP_ID',
            'GITHUB_APP_INSTALLATION_ID',
            'GITHUB_APP_PRIVATE_KEY_BASE64',
          ]}
          docsHint="See docs/GITHUB-APP-SETUP.md"
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter repositories by name, language, or description…"
                aria-label="Filter repositories"
                className="pl-9"
              />
            </div>
            <Button
              variant={favoritesOnly ? 'secondary' : 'outline'}
              onClick={() => setFavoritesOnly((v) => !v)}
            >
              <Star className="size-4" aria-hidden="true" />
              <span>Favorites</span>
            </Button>
          </div>

          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-36 w-full" />
              ))}
            </div>
          ) : isError ? (
            <IntegrationBanner
              variant="error"
              title="GitHub API connection error"
              description={error instanceof Error ? error.message : 'Unable to fetch repositories.'}
              onRetry={() => void refetch()}
            />
          ) : filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface p-10 text-center text-sm text-muted-foreground">
              No authorized repositories match your current filter.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filtered.map((repo) => (
                <article
                  key={repo.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface p-5"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          href={`/github/repositories/${repo.owner}/${repo.name}`}
                          className="truncate text-base font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {repo.fullName}
                        </Link>
                        <Badge variant={repo.private ? 'secondary' : 'outline'}>
                          {repo.private ? (
                            <>
                              <Lock className="size-3" aria-hidden="true" />
                              <span>Private</span>
                            </>
                          ) : (
                            'Public'
                          )}
                        </Badge>
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(repo)}
                        aria-label={repo.isFavorite ? 'Unstar favorite repo' : 'Mark repo favorite'}
                        className="rounded p-1 text-muted-foreground hover:text-warning"
                      >
                        <Star
                          className={`size-4 ${repo.isFavorite ? 'fill-warning text-warning' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                    <p className="line-clamp-2 text-sm text-muted-foreground">
                      {repo.description || 'No description provided.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground tabular-nums">
                    <div className="flex flex-wrap items-center gap-3">
                      {repo.language ? (
                        <span className="font-medium text-foreground">{repo.language}</span>
                      ) : null}
                      <span className="inline-flex items-center gap-1">
                        <GitBranch className="size-3.5" aria-hidden="true" />
                        {repo.defaultBranch}
                      </span>
                      <span>★ {formatNumber(repo.stargazersCount)}</span>
                      <span className="inline-flex items-center gap-1">
                        <GitFork className="size-3.5" aria-hidden="true" />
                        {formatNumber(repo.forksCount)}
                      </span>
                      {repo.updatedAt ? <span>Updated {formatRelativeTime(repo.updatedAt)}</span> : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/editor?owner=${repo.owner}&repo=${repo.name}`}>Code</Link>
                      </Button>
                      <Button size="icon-sm" variant="ghost" asChild>
                        <a
                          href={repo.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${repo.fullName} on GitHub`}
                        >
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
