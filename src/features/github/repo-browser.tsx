'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ChevronRight,
  Code2,
  ExternalLink,
  FileCode2,
  Folder,
  GitBranch,
  GitCommit,
  GitMerge,
  GitPullRequest,
  Lock,
  MessageSquarePlus,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { IntegrationBanner } from '@/components/shared/integration-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-provider';
import { formatBytes, formatDateTime, formatRelativeTime } from '@/lib/utils';

type RepoTab = 'files' | 'branches' | 'commits' | 'pull-requests' | 'issues' | 'actions';

interface RepoBrowserProps {
  owner: string;
  repo: string;
  initialTab?: RepoTab;
  githubConfigured: boolean;
}

interface OverviewPayload {
  repo: {
    fullName: string;
    description: string | null;
    private: boolean;
    defaultBranch: string;
    htmlUrl: string;
    language: string | null;
  };
  branches: Array<{ name: string; sha: string; protected: boolean }>;
  readmeHtml: string | null;
}

export function RepoBrowser({
  owner,
  repo,
  initialTab = 'files',
  githubConfigured,
}: RepoBrowserProps) {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [tab, setTab] = React.useState<RepoTab>(initialTab);
  const [branch, setBranch] = React.useState<string>('');
  const [currentPath, setCurrentPath] = React.useState('');

  // Branch creation & compare
  const [newBranchOpen, setNewBranchOpen] = React.useState(false);
  const [newBranchName, setNewBranchName] = React.useState('');
  const [compareBase, setCompareBase] = React.useState('');
  const [compareHead, setCompareHead] = React.useState('');

  // Commit detail modal
  const [commitShaDetail, setCommitShaDetail] = React.useState<string | null>(null);

  // Pull request creation & merge
  const [newPrOpen, setNewPrOpen] = React.useState(false);
  const [prTitle, setPrTitle] = React.useState('');
  const [prBody, setPrBody] = React.useState('');
  const [prHead, setPrHead] = React.useState('');
  const [prBase, setPrBase] = React.useState('');
  const [prDetailNum, setPrDetailNum] = React.useState<number | null>(null);
  const [mergeConfirmPr, setMergeConfirmPr] = React.useState<number | null>(null);

  // Issue creation & comment
  const [newIssueOpen, setNewIssueOpen] = React.useState(false);
  const [issueTitle, setIssueTitle] = React.useState('');
  const [issueBody, setIssueBody] = React.useState('');
  const [commentIssueNum, setCommentIssueNum] = React.useState<number | null>(null);
  const [commentText, setCommentText] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const overviewQuery = useQuery<OverviewPayload>({
    queryKey: ['github-overview', owner, repo],
    enabled: githubConfigured,
    queryFn: async () => {
      const res = await fetch(`/api/github/repos/${owner}/${repo}`);
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(b.error?.message || 'Failed to load repository');
      }
      return res.json();
    },
  });

  const effectiveBranch = branch || overviewQuery.data?.repo.defaultBranch || '';
  const effectivePrBase = prBase || overviewQuery.data?.repo.defaultBranch || '';
  const effectiveCompareBase = compareBase || overviewQuery.data?.repo.defaultBranch || '';

  const contentsQuery = useQuery({
    queryKey: ['github-contents', owner, repo, effectiveBranch, currentPath],
    enabled: githubConfigured && tab === 'files' && Boolean(effectiveBranch),
    queryFn: async () => {
      const params = new URLSearchParams({ ref: effectiveBranch, path: currentPath });
      const res = await fetch(`/api/github/repos/${owner}/${repo}/contents?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to load repository contents');
      return res.json();
    },
  });

  const commitsQuery = useQuery<{
    commits: Array<{ sha: string; message: string; authorName: string; date: string | null; htmlUrl: string }>;
  }>({
    queryKey: ['github-commits', owner, repo, effectiveBranch],
    enabled: githubConfigured && tab === 'commits' && Boolean(effectiveBranch),
    queryFn: async () => {
      const res = await fetch(
        `/api/github/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(effectiveBranch)}`,
      );
      if (!res.ok) throw new Error('Failed to load commits');
      return res.json();
    },
  });

  const commitDetailQuery = useQuery({
    queryKey: ['github-commit-detail', owner, repo, commitShaDetail],
    enabled: Boolean(commitShaDetail),
    queryFn: async () => {
      const res = await fetch(
        `/api/github/repos/${owner}/${repo}/commits?commitSha=${encodeURIComponent(commitShaDetail!)}`,
      );
      if (!res.ok) throw new Error('Failed to load commit details');
      return res.json();
    },
  });

  const compareQuery = useQuery({
    queryKey: ['github-compare', owner, repo, effectiveCompareBase, compareHead],
    enabled:
      githubConfigured &&
      tab === 'branches' &&
      Boolean(effectiveCompareBase) &&
      Boolean(compareHead) &&
      effectiveCompareBase !== compareHead,
    queryFn: async () => {
      const res = await fetch(
        `/api/github/repos/${owner}/${repo}/branches?base=${encodeURIComponent(effectiveCompareBase)}&head=${encodeURIComponent(compareHead)}`,
      );
      if (!res.ok) throw new Error('Failed to compare branches');
      return res.json();
    },
  });

  const pullsQuery = useQuery<{
    items: Array<{
      number: number;
      title: string;
      state: string;
      headRef: string;
      baseRef: string;
      author: string;
      updatedAt: string;
      htmlUrl: string;
    }>;
  }>({
    queryKey: ['github-pulls', owner, repo],
    enabled: githubConfigured && tab === 'pull-requests',
    queryFn: async () => {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/pulls?state=all`);
      if (!res.ok) throw new Error('Failed to load pull requests');
      return res.json();
    },
  });

  const prDetailQuery = useQuery({
    queryKey: ['github-pr-detail', owner, repo, prDetailNum],
    enabled: Boolean(prDetailNum),
    queryFn: async () => {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/pulls?number=${prDetailNum}`);
      if (!res.ok) throw new Error('Failed to load pull request details');
      return res.json();
    },
  });

  const issuesQuery = useQuery<{
    items: Array<{
      number: number;
      title: string;
      body: string;
      state: 'open' | 'closed';
      author: string;
      comments: number;
      updatedAt: string;
      htmlUrl: string;
    }>;
  }>({
    queryKey: ['github-issues', owner, repo],
    enabled: githubConfigured && tab === 'issues',
    queryFn: async () => {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/issues?state=all`);
      if (!res.ok) throw new Error('Failed to load issues');
      return res.json();
    },
  });

  const actionsQuery = useQuery<{
    workflows: Array<{ id: number; name: string; path: string; state: string; htmlUrl: string }>;
    runs: Array<{
      id: number;
      name: string;
      status: string | null;
      conclusion: string | null;
      branch: string | null;
      sha: string;
      createdAt: string;
      htmlUrl: string;
    }>;
  }>({
    queryKey: ['github-actions', owner, repo],
    enabled: githubConfigured && tab === 'actions',
    queryFn: async () => {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/actions`);
      if (!res.ok) throw new Error('Failed to load GitHub Actions');
      return res.json();
    },
  });

  if (!githubConfigured) {
    return (
      <IntegrationBanner
        title="GitHub App Not Configured"
        description="Configure your GitHub App credentials to inspect repositories, branches, commits, pull requests, issues, and Actions."
        missingVars={[
          'GITHUB_APP_ID',
          'GITHUB_APP_INSTALLATION_ID',
          'GITHUB_APP_PRIVATE_KEY_BASE64',
        ]}
      />
    );
  }

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/branches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newBranch: newBranchName, fromBranch: effectiveBranch }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Branch creation failed');
      setNewBranchOpen(false);
      setBranch(newBranchName);
      setNewBranchName('');
      notify({ title: 'Branch created', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['github-overview', owner, repo] });
    } catch (err) {
      notify({
        title: 'Branch creation failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/pulls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: prTitle, body: prBody, head: prHead, base: effectivePrBase }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'PR creation failed');
      setNewPrOpen(false);
      setPrTitle('');
      setPrBody('');
      notify({ title: 'Pull request opened', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['github-pulls', owner, repo] });
    } catch (err) {
      notify({
        title: 'Failed to create PR',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleMergePr = async () => {
    if (!mergeConfirmPr) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/pulls`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pullNumber: mergeConfirmPr, mergeMethod: 'squash' }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Merge failed');
      setMergeConfirmPr(null);
      setPrDetailNum(null);
      notify({ title: `Merged PR #${mergeConfirmPr}`, variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['github-pulls', owner, repo] });
    } catch (err) {
      notify({
        title: 'Merge failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/issues`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: issueTitle, body: issueBody }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Issue creation failed');
      setNewIssueOpen(false);
      setIssueTitle('');
      setIssueBody('');
      notify({ title: 'Issue created', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['github-issues', owner, repo] });
    } catch (err) {
      notify({
        title: 'Failed to create issue',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleIssueState = async (issueNumber: number, nextState: 'open' | 'closed') => {
    await fetch(`/api/github/repos/${owner}/${repo}/issues`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueNumber, state: nextState }),
    });
    void queryClient.invalidateQueries({ queryKey: ['github-issues', owner, repo] });
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentIssueNum || !commentText.trim()) return;
    setBusy(true);
    try {
      await fetch(`/api/github/repos/${owner}/${repo}/issues`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueNumber: commentIssueNum, comment: commentText }),
      });
      setCommentIssueNum(null);
      setCommentText('');
      notify({ title: 'Comment posted', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['github-issues', owner, repo] });
    } finally {
      setBusy(false);
    }
  };

  const pathSegments = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const branches = overviewQuery.data?.branches ?? [];

  const navTabs: Array<{ id: RepoTab; label: string; href: string }> = [
    { id: 'files', label: 'Files', href: `/github/repositories/${owner}/${repo}` },
    { id: 'branches', label: 'Branches', href: `/github/repositories/${owner}/${repo}/branches` },
    { id: 'commits', label: 'Commits', href: `/github/repositories/${owner}/${repo}/commits` },
    {
      id: 'pull-requests',
      label: 'Pull Requests',
      href: `/github/repositories/${owner}/${repo}/pull-requests`,
    },
    { id: 'issues', label: 'Issues', href: `/github/repositories/${owner}/${repo}/issues` },
    { id: 'actions', label: 'Actions', href: `/github/repositories/${owner}/${repo}` },
  ];

  return (
    <div className="flex flex-col gap-5">
      {overviewQuery.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : overviewQuery.isError ? (
        <IntegrationBanner
          variant="error"
          title="Could not load repository"
          description={
            overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : 'Repository error'
          }
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : overviewQuery.data ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  {overviewQuery.data.repo.fullName}
                </h1>
                <Badge variant={overviewQuery.data.repo.private ? 'secondary' : 'outline'}>
                  {overviewQuery.data.repo.private ? (
                    <>
                      <Lock className="size-3" aria-hidden="true" />
                      <span>Private</span>
                    </>
                  ) : (
                    'Public'
                  )}
                </Badge>
              </div>
              {overviewQuery.data.repo.description ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  {overviewQuery.data.repo.description}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={effectiveBranch} onValueChange={setBranch}>
                <SelectTrigger className="w-44" aria-label="Select branch">
                  <GitBranch className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <SelectValue placeholder="Branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.name} value={b.name}>
                      {b.name} {b.protected ? '(protected)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" asChild>
                <Link
                  href={`/editor?owner=${owner}&repo=${repo}&branch=${encodeURIComponent(effectiveBranch)}`}
                >
                  <Code2 className="size-4" aria-hidden="true" />
                  <span>Edit in Studio</span>
                </Link>
              </Button>
              <Button variant="ghost" size="icon" asChild>
                <a
                  href={overviewQuery.data.repo.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open repository on GitHub"
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </Button>
            </div>
          </div>

          {/* Sub-navigation tabs */}
          <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
            {navTabs.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-accent-soft text-accent-soft-foreground'
                    : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Tab: Files & README */}
          {tab === 'files' ? (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => setCurrentPath('')}
                  className="font-medium text-primary hover:underline"
                >
                  {repo}
                </button>
                {pathSegments.map((seg, idx) => {
                  const target = pathSegments.slice(0, idx + 1).join('/');
                  return (
                    <React.Fragment key={target}>
                      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => setCurrentPath(target)}
                        className="text-foreground hover:underline"
                      >
                        {seg}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>

              {contentsQuery.isLoading ? (
                <Skeleton className="h-52 w-full" />
              ) : contentsQuery.data?.kind === 'directory' ? (
                <div className="overflow-hidden rounded-xl border border-border bg-surface">
                  <ul className="divide-y divide-border">
                    {contentsQuery.data.entries.map(
                      (entry: { name: string; path: string; type: string; size: number }) => (
                        <li key={entry.path}>
                          <button
                            type="button"
                            onClick={() => setCurrentPath(entry.path)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-surface-subtle"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              {entry.type === 'dir' ? (
                                <Folder className="size-4 shrink-0 text-primary" aria-hidden="true" />
                              ) : (
                                <FileCode2
                                  className="size-4 shrink-0 text-muted-foreground"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="truncate font-medium">{entry.name}</span>
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {entry.type === 'dir' ? 'Folder' : formatBytes(entry.size)}
                            </span>
                          </button>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              ) : contentsQuery.data?.kind === 'file' ? (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="font-mono text-sm">{contentsQuery.data.path}</CardTitle>
                      <CardDescription>{formatBytes(contentsQuery.data.size)}</CardDescription>
                    </div>
                    <Button size="sm" asChild>
                      <Link
                        href={`/editor?owner=${owner}&repo=${repo}&branch=${encodeURIComponent(
                          effectiveBranch,
                        )}&path=${encodeURIComponent(contentsQuery.data.path)}`}
                      >
                        Edit in Code Studio
                      </Link>
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <pre className="max-h-[60dvh] overflow-auto rounded-lg border border-border bg-surface-subtle p-4 font-mono text-xs leading-relaxed">
                      {contentsQuery.data.content}
                    </pre>
                  </CardContent>
                </Card>
              ) : contentsQuery.data?.kind === 'image' ? (
                <Card>
                  <CardContent className="flex flex-col items-center p-6">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={contentsQuery.data.dataUrl}
                      alt={contentsQuery.data.name}
                      className="max-h-96 rounded-lg object-contain"
                    />
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
                    <ShieldAlert className="size-5 shrink-0 text-warning" aria-hidden="true" />
                    <span>{contentsQuery.data?.message ?? 'Item cannot be displayed inline.'}</span>
                  </CardContent>
                </Card>
              )}

              {!currentPath && overviewQuery.data.readmeHtml ? (
                <Card>
                  <CardHeader>
                    <CardTitle>README</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div
                      className="prose prose-sm dark:prose-invert max-w-none space-y-3 text-sm leading-relaxed [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-surface-subtle [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-surface-subtle [&_pre]:p-3"
                      dangerouslySetInnerHTML={{ __html: overviewQuery.data.readmeHtml }}
                    />
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}

          {/* Tab: Branches & Compare */}
          {tab === 'branches' ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Branches ({branches.length})</h2>
                <Button size="sm" onClick={() => setNewBranchOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  <span>New Branch</span>
                </Button>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border bg-surface">
                {branches.map((b) => (
                  <div
                    key={b.name}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <GitBranch className="size-4 text-muted-foreground" aria-hidden="true" />
                      <span className="font-mono font-medium">{b.name}</span>
                      {b.protected ? <Badge variant="warning">Protected</Badge> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-xs text-muted-foreground">
                        {b.sha.slice(0, 7)}
                      </code>
                      <Button
                        size="sm"
                        variant={effectiveBranch === b.name ? 'secondary' : 'outline'}
                        onClick={() => setBranch(b.name)}
                      >
                        {effectiveBranch === b.name ? 'Selected' : 'Switch'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Compare Branches</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select value={effectiveCompareBase} onValueChange={setCompareBase}>
                      <SelectTrigger aria-label="Base branch">
                        <SelectValue placeholder="Base branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branches.map((b) => (
                          <SelectItem key={b.name} value={b.name}>
                            base: {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={compareHead} onValueChange={setCompareHead}>
                      <SelectTrigger aria-label="Head branch">
                        <SelectValue placeholder="Compare head branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branches.map((b) => (
                          <SelectItem key={b.name} value={b.name}>
                            head: {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {compareQuery.data?.comparison ? (
                    <div className="rounded-lg border border-border bg-surface-subtle p-3 text-xs">
                      <p className="font-medium">
                        Status: {compareQuery.data.comparison.status} · Ahead by{' '}
                        {compareQuery.data.comparison.aheadBy} commit(s) ·{' '}
                        {compareQuery.data.comparison.files.length} changed file(s)
                      </p>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {/* Tab: Commits */}
          {tab === 'commits' ? (
            <div className="divide-y divide-border rounded-xl border border-border bg-surface">
              {(commitsQuery.data?.commits ?? []).map((commit) => (
                <div
                  key={commit.sha}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setCommitShaDetail(commit.sha)}
                      className="truncate text-left text-sm font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {commit.message.split('\n')[0]}
                    </button>
                    <p className="text-xs text-muted-foreground">
                      {commit.authorName} ·{' '}
                      {commit.date ? formatRelativeTime(commit.date) : '—'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCommitShaDetail(commit.sha)}
                    >
                      <GitCommit className="size-3.5" aria-hidden="true" />
                      <span className="font-mono">{commit.sha.slice(0, 7)}</span>
                    </Button>
                    <Button size="icon-sm" variant="ghost" asChild>
                      <a
                        href={commit.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open commit on GitHub"
                      >
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                      </a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Tab: Pull Requests */}
          {tab === 'pull-requests' ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Pull Requests</h2>
                <Button size="sm" onClick={() => setNewPrOpen(true)}>
                  <GitPullRequest className="size-4" aria-hidden="true" />
                  <span>New Pull Request</span>
                </Button>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border bg-surface">
                {(pullsQuery.data?.items ?? []).length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    No pull requests found.
                  </p>
                ) : (
                  pullsQuery.data?.items.map((pr) => (
                    <div
                      key={pr.number}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge variant={pr.state === 'open' ? 'success' : 'secondary'}>
                            {pr.state}
                          </Badge>
                          <button
                            type="button"
                            onClick={() => setPrDetailNum(pr.number)}
                            className="truncate text-left text-sm font-medium hover:underline"
                          >
                            #{pr.number} {pr.title}
                          </button>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {pr.headRef} → {pr.baseRef} · by {pr.author} ·{' '}
                          {formatRelativeTime(pr.updatedAt)}
                        </p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => setPrDetailNum(pr.number)}>
                        Inspect
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {/* Tab: Issues */}
          {tab === 'issues' ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Issues</h2>
                <Button size="sm" onClick={() => setNewIssueOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  <span>New Issue</span>
                </Button>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border bg-surface">
                {(issuesQuery.data?.items ?? []).length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    No issues recorded.
                  </p>
                ) : (
                  issuesQuery.data?.items.map((issue) => (
                    <div
                      key={issue.number}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge variant={issue.state === 'open' ? 'success' : 'secondary'}>
                            {issue.state}
                          </Badge>
                          <span className="truncate text-sm font-medium">
                            #{issue.number} {issue.title}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {issue.comments} comment(s) · updated {formatRelativeTime(issue.updatedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setCommentIssueNum(issue.number)}
                        >
                          <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                          <span>Comment</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void handleToggleIssueState(
                              issue.number,
                              issue.state === 'open' ? 'closed' : 'open',
                            )
                          }
                        >
                          {issue.state === 'open' ? 'Close' : 'Reopen'}
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {/* Tab: GitHub Actions */}
          {tab === 'actions' ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">GitHub Actions (Read-Only)</h2>
                <span className="text-xs text-muted-foreground">
                  Workflow edits and dispatch require dedicated Actions write permissions on GitHub.
                </span>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border bg-surface">
                {(actionsQuery.data?.runs ?? []).length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    No workflow runs recorded for this repository.
                  </p>
                ) : (
                  actionsQuery.data?.runs.map((run) => (
                    <div
                      key={run.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <Activity className="size-4 text-primary" aria-hidden="true" />
                        <div>
                          <p className="font-medium">{run.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {run.branch ?? 'detached'} · {run.sha.slice(0, 7)} ·{' '}
                            {formatDateTime(run.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            run.conclusion === 'success'
                              ? 'success'
                              : run.conclusion === 'failure'
                                ? 'destructive'
                                : 'secondary'
                          }
                        >
                          {run.conclusion ?? run.status ?? 'queued'}
                        </Badge>
                        <Button size="sm" variant="outline" asChild>
                          <a href={run.htmlUrl} target="_blank" rel="noopener noreferrer">
                            View on GitHub
                          </a>
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* Dialogs */}
      <Dialog open={newBranchOpen} onOpenChange={setNewBranchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Branch</DialogTitle>
            <DialogDescription>Branching from {effectiveBranch}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateBranch} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-branch-input">New Branch Name</Label>
              <Input
                id="new-branch-input"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="feat/workspace-update…"
                required
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewBranchOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Create Branch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(commitShaDetail)}
        onOpenChange={(o) => !o && setCommitShaDetail(null)}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Commit {commitShaDetail?.slice(0, 7)}</DialogTitle>
          </DialogHeader>
          {commitDetailQuery.data?.commit ? (
            <div className="flex flex-col gap-3 text-xs">
              <p className="text-sm font-medium">{commitDetailQuery.data.commit.message}</p>
              <p className="text-muted-foreground tabular-nums">
                +{commitDetailQuery.data.commit.stats.additions} / -
                {commitDetailQuery.data.commit.stats.deletions} across{' '}
                {commitDetailQuery.data.commit.files.length} file(s)
              </p>
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {commitDetailQuery.data.commit.files.map(
                  (f: { filename: string; status: string; patch: string | null }) => (
                    <div key={f.filename} className="rounded-lg border border-border p-3">
                      <p className="font-mono font-medium">
                        {f.filename} ({f.status})
                      </p>
                      {f.patch ? (
                        <pre className="mt-2 overflow-x-auto rounded bg-surface-subtle p-2 font-mono text-[11px]">
                          {f.patch}
                        </pre>
                      ) : null}
                    </div>
                  ),
                )}
              </div>
            </div>
          ) : (
            <Skeleton className="h-32 w-full" />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={newPrOpen} onOpenChange={setNewPrOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open Pull Request</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreatePr} className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pr-head">Head Branch</Label>
                <Select value={prHead} onValueChange={setPrHead}>
                  <SelectTrigger id="pr-head">
                    <SelectValue placeholder="Source branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.name} value={b.name}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pr-base">Base Branch</Label>
                <Select value={effectivePrBase} onValueChange={setPrBase}>
                  <SelectTrigger id="pr-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.name} value={b.name}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pr-title">Title</Label>
              <Input
                id="pr-title"
                value={prTitle}
                onChange={(e) => setPrTitle(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pr-body">Description</Label>
              <Textarea
                id="pr-body"
                value={prBody}
                onChange={(e) => setPrBody(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewPrOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !prHead || !effectivePrBase}>
                Create Pull Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(prDetailNum)} onOpenChange={(o) => !o && setPrDetailNum(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Pull Request #{prDetailNum}</DialogTitle>
          </DialogHeader>
          {prDetailQuery.data?.pullRequest ? (
            <div className="flex flex-col gap-3 text-sm">
              <p className="font-semibold">{prDetailQuery.data.pullRequest.title}</p>
              <p className="text-xs text-muted-foreground">
                {prDetailQuery.data.pullRequest.headRef} → {prDetailQuery.data.pullRequest.baseRef} ·{' '}
                Mergeable: {String(prDetailQuery.data.pullRequest.mergeable ?? 'unknown')}
              </p>
              {prDetailQuery.data.pullRequest.state === 'open' &&
              !prDetailQuery.data.pullRequest.merged ? (
                <div className="flex justify-end">
                  <Button onClick={() => setMergeConfirmPr(prDetailNum)}>
                    <GitMerge className="size-4" aria-hidden="true" />
                    <span>Squash & Merge</span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <Skeleton className="h-28 w-full" />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={newIssueOpen} onOpenChange={setNewIssueOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Issue</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateIssue} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="issue-title">Title</Label>
              <Input
                id="issue-title"
                value={issueTitle}
                onChange={(e) => setIssueTitle(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="issue-body">Description</Label>
              <Textarea
                id="issue-body"
                value={issueBody}
                onChange={(e) => setIssueBody(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewIssueOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Create Issue
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(commentIssueNum)}
        onOpenChange={(o) => !o && setCommentIssueNum(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Comment to Issue #{commentIssueNum}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddComment} className="flex flex-col gap-3">
            <Textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Write comment…"
              required
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setCommentIssueNum(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Post Comment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(mergeConfirmPr)}
        onOpenChange={(o) => !o && setMergeConfirmPr(null)}
        title={`Merge Pull Request #${mergeConfirmPr ?? ''}?`}
        description="Merging respects GitHub branch protection and required status checks. Confirm to squash and merge."
        confirmLabel="Confirm Merge"
        busy={busy}
        onConfirm={handleMergePr}
      />
    </div>
  );
}
