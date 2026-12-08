'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Award,
  CheckCircle2,
  Code2,
  FileText,
  FolderKanban,
  GitBranch,
  Globe,
  HardDrive,
  Plug,
  RefreshCw,
  Rocket,
  Star,
  Upload,
} from 'lucide-react';
import { IntegrationBanner } from '@/components/shared/integration-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { formatBytes, formatNumber, formatRelativeTime } from '@/lib/utils';
import type { StorageBreakdown } from '@/types/workspace';

interface DashboardPayload {
  counts: {
    totalFiles: number;
    documents: number;
    certificates: number;
    resumes: number;
    githubRepos: number | null;
  };
  storage: StorageBreakdown;
  publishedResume: { title: string; versionLabel: string; publishedAt: string } | null;
  recentFiles: Array<{
    id: string;
    name: string;
    category: string;
    sizeBytes: number;
    updatedAt: string;
  }>;
  favoriteFiles: Array<{ id: string; name: string; category: string; sizeBytes: number }>;
  favoriteRepos: Array<{ fullName: string; language: string | null; defaultBranch: string }>;
  recentDeployments: Array<{
    uid: string;
    name: string;
    state: string;
    target: string | null;
    createdAt: number;
    url: string;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    targetType: string;
    status: string;
    createdAt: string;
  }>;
  integrations: {
    auth: boolean;
    database: boolean;
    r2Private: boolean;
    r2Public: boolean;
    github: boolean;
    githubConfigured: boolean;
    githubError: string | null;
    vercel: boolean;
    vercelConfigured: boolean;
    vercelError: string | null;
  };
}

export function DashboardView() {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<DashboardPayload>({
    queryKey: ['dashboard-overview'],
    queryFn: async () => {
      const res = await fetch('/api/dashboard');
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(b.error?.message || 'Failed to load dashboard');
      }
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <IntegrationBanner
        variant="error"
        title="Dashboard overview failed to load"
        description={error instanceof Error ? error.message : 'Unable to query workspace data.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const statItems = [
    {
      label: 'Stored Files',
      value: formatNumber(data.counts.totalFiles),
      href: '/drive',
      icon: HardDrive,
    },
    {
      label: 'Documents',
      value: formatNumber(data.counts.documents),
      href: '/documents',
      icon: FileText,
    },
    {
      label: 'Certificates',
      value: formatNumber(data.counts.certificates),
      href: '/certificates',
      icon: Award,
    },
    {
      label: 'Resumes',
      value: formatNumber(data.counts.resumes),
      href: '/resumes',
      icon: FolderKanban,
    },
    {
      label: 'Authorized Repos',
      value:
        data.counts.githubRepos !== null
          ? formatNumber(data.counts.githubRepos)
          : 'Not connected',
      href: '/github',
      icon: GitBranch,
    },
  ];

  const integrationChips = [
    { label: 'Google OAuth', ok: data.integrations.auth },
    { label: 'Database', ok: data.integrations.database },
    { label: 'R2 Private', ok: data.integrations.r2Private },
    { label: 'R2 Public', ok: data.integrations.r2Public },
    { label: 'GitHub App', ok: data.integrations.github },
    { label: 'Vercel', ok: data.integrations.vercel },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Command Center
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Live metrics, storage health, repositories, deployments, and recent vault activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button size="sm" asChild>
            <Link href="/drive">
              <Upload className="size-3.5" aria-hidden="true" />
              <span>Upload to Drive</span>
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/editor">
              <Code2 className="size-3.5" aria-hidden="true" />
              <span>Code Studio</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* Stat Strip (single hairline-divided surface) */}
      <div className="grid divide-y divide-border rounded-xl border border-border bg-surface sm:grid-cols-2 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
        {statItems.map((stat, idx) => {
          const Icon = stat.icon;
          const isFifth = idx === 4;
          return (
            <Link
              key={stat.label}
              href={stat.href}
              className={`flex items-center justify-between gap-3 p-4 transition-colors hover:bg-surface-subtle/50 ${
                idx % 2 === 1 ? 'sm:border-l sm:border-border lg:border-l-0' : ''
              } ${isFifth ? 'sm:col-span-2 lg:col-span-1' : ''}`}
            >
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{stat.label}</p>
                <p className="mt-1 truncate text-xl font-semibold tracking-tight text-foreground tabular-nums">
                  {stat.value}
                </p>
              </div>
              <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
            </Link>
          );
        })}
      </div>

      {/* Storage & Published Resume + Integration Matrix */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Tracked Storage Quota</CardTitle>
              <CardDescription className="tabular-nums">
                {formatBytes(data.storage.totalTrackedBytes)} used ·{' '}
                {formatBytes(data.storage.remainingBytes)} remaining of{' '}
                {formatBytes(data.storage.quotaBytes)}
              </CardDescription>
            </div>
            <Badge
              variant={
                data.storage.warningLevel === 'critical' || data.storage.warningLevel === 'exceeded'
                  ? 'destructive'
                  : data.storage.warningLevel === 'warning'
                    ? 'warning'
                    : 'secondary'
              }
            >
              {data.storage.usedPercent}% used
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Progress value={data.storage.usedPercent} aria-label="Storage quota progress" />
            <div className="grid grid-cols-2 gap-3 pt-1 text-xs text-muted-foreground tabular-nums sm:grid-cols-4">
              <div>
                <p>Active Files</p>
                <p className="font-medium text-foreground">
                  {formatBytes(data.storage.activeFilesBytes)}
                </p>
              </div>
              <div>
                <p>Prior Versions</p>
                <p className="font-medium text-foreground">
                  {formatBytes(data.storage.previousVersionsBytes)}
                </p>
              </div>
              <div>
                <p>Trash</p>
                <p className="font-medium text-foreground">
                  {formatBytes(data.storage.trashedBytes)}
                </p>
              </div>
              <div>
                <p>Publications</p>
                <p className="font-medium text-foreground">
                  {formatBytes(data.storage.publicationsBytes)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Published Resume</span>
              <Globe className="size-4 text-secondary" aria-hidden="true" />
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {data.publishedResume ? (
              <>
                <p className="text-sm font-medium text-foreground">{data.publishedResume.title}</p>
                <div className="flex items-center gap-2">
                  <Badge variant="success">{data.publishedResume.versionLabel}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {formatRelativeTime(data.publishedResume.publishedAt)}
                  </span>
                </div>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/resumes">Manage Versions</Link>
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  No resume version is currently published on{' '}
                  <code className="font-mono">/api/public/resume</code>.
                </p>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/resumes">Open Resume Manager</Link>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Integration Status Bar */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <Plug className="size-4 text-primary" aria-hidden="true" />
            <CardTitle>Integration Status</CardTitle>
          </div>
          <Button size="sm" variant="ghost" asChild>
            <Link href="/settings/integrations">Test Connections</Link>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {integrationChips.map((chip) => (
            <Badge key={chip.label} variant={chip.ok ? 'success' : 'outline'}>
              {chip.ok ? (
                <CheckCircle2 className="size-3" aria-hidden="true" />
              ) : null}
              <span>
                {chip.label}: {chip.ok ? 'Connected' : 'Not connected'}
              </span>
            </Badge>
          ))}
        </CardContent>
      </Card>

      {/* Main Content Columns: Recent Files + Deployments + Activity + Favorites */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent Files</CardTitle>
            <Button size="sm" variant="ghost" asChild>
              <Link href="/recent">View All</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {data.recentFiles.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No files uploaded yet.
              </p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.recentFiles.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{file.name}</p>
                      <p className="text-xs text-muted-foreground">{file.category}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formatBytes(file.sizeBytes)} · {formatRelativeTime(file.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Rocket className="size-4 text-primary" aria-hidden="true" />
              <span>Recent Vercel Deployments</span>
            </CardTitle>
            <Button size="sm" variant="ghost" asChild>
              <Link href="/deployments">Open Center</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {!data.integrations.vercelConfigured ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Vercel API is not configured. Add{' '}
                <code className="font-mono">VERCEL_API_TOKEN</code> and{' '}
                <code className="font-mono">VERCEL_ALLOWED_PROJECT_IDS</code> to monitor builds.
              </p>
            ) : data.integrations.vercelError ? (
              <p className="py-6 text-center text-sm text-destructive">
                {data.integrations.vercelError}
              </p>
            ) : data.recentDeployments.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No deployments returned for allowlisted projects.
              </p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.recentDeployments.map((dep) => (
                  <li key={dep.uid} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{dep.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {dep.target ?? 'preview'} · {formatRelativeTime(new Date(dep.createdAt))}
                      </p>
                    </div>
                    <Badge
                      variant={
                        dep.state === 'READY'
                          ? 'success'
                          : dep.state === 'ERROR'
                            ? 'destructive'
                            : 'secondary'
                      }
                    >
                      {dep.state}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Star className="size-4 text-warning" aria-hidden="true" />
              <span>Pinned & Favorites</span>
            </CardTitle>
            <Button size="sm" variant="ghost" asChild>
              <Link href="/favorites">All Favorites</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {data.favoriteFiles.length === 0 && data.favoriteRepos.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Star files in Drive or repositories in GitHub to pin them here.
              </p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.favoriteRepos.map((repo) => (
                  <li
                    key={repo.fullName}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <Link
                      href={`/github/repositories/${repo.fullName}`}
                      className="truncate font-medium text-primary hover:underline"
                    >
                      {repo.fullName}
                    </Link>
                    <Badge variant="outline">{repo.defaultBranch}</Badge>
                  </li>
                ))}
                {data.favoriteFiles.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="truncate font-medium">{file.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Activity className="size-4 text-primary" aria-hidden="true" />
              <span>Recent Security & Vault Activity</span>
            </CardTitle>
            <Button size="sm" variant="ghost" asChild>
              <Link href="/activity">Audit Log</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {data.recentActivity.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No audit events recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-border text-xs">
                {data.recentActivity.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-foreground">{ev.action}</span>
                      <span className="ml-2 text-muted-foreground">{ev.targetType}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant={
                          ev.status === 'succeeded'
                            ? 'success'
                            : ev.status === 'rejected' || ev.status === 'failed'
                              ? 'destructive'
                              : 'secondary'
                        }
                      >
                        {ev.status}
                      </Badge>
                      <span className="text-muted-foreground tabular-nums">
                        {formatRelativeTime(ev.createdAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
