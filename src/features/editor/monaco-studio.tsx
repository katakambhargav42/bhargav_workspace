'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type * as MonacoApi from 'monaco-editor';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  FileCode2,
  FileDiff,
  FilePlus2,
  Folder,
  FolderOpen,
  GitBranch,
  GitCommit,
  PanelLeft,
  Redo2,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Undo2,
  WrapText,
  X,
} from 'lucide-react';
import { IntegrationBanner } from '@/components/shared/integration-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { DEFAULT_PROTECTED_BRANCHES } from '@/lib/constants';
import type { RepoSummary } from '@/server/github/service';

const MonacoEditor = dynamic(
  async () => {
    const mod = await import('@monaco-editor/react');
    mod.loader.config({ paths: { vs: '/monaco/vs' } });
    return mod.default;
  },
  {
    ssr: false,
    loading: () => <Skeleton className="h-[520px] w-full" />,
  },
);

const MonacoDiffEditor = dynamic(
  async () => {
    const mod = await import('@monaco-editor/react');
    mod.loader.config({ paths: { vs: '/monaco/vs' } });
    return mod.DiffEditor;
  },
  {
    ssr: false,
    loading: () => <Skeleton className="h-[520px] w-full" />,
  },
);

const DRAFT_STORAGE_KEY = 'bw_studio_drafts_v1';
const DRAFT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

interface OpenFileTab {
  path: string;
  originalContent: string;
  content: string;
  action: 'upsert' | 'delete';
  isNew?: boolean;
}

interface StoredDraftEntry {
  content: string;
  updatedAt: number;
}

function detectLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    json: 'json',
    md: 'markdown',
    mdx: 'markdown',
    css: 'css',
    scss: 'scss',
    html: 'html',
    xml: 'xml',
    yaml: 'yaml',
    yml: 'yaml',
    py: 'python',
    java: 'java',
    sql: 'sql',
    sh: 'shell',
    bash: 'shell',
    txt: 'plaintext',
  };
  return map[ext] ?? 'plaintext';
}

function loadDrafts(): Record<string, StoredDraftEntry> {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredDraftEntry>;
    const cutoff = Date.now() - DRAFT_RETENTION_MS;
    const pruned: Record<string, StoredDraftEntry> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.updatedAt === 'number' && v.updatedAt >= cutoff) {
        pruned[k] = v;
      }
    }
    return pruned;
  } catch {
    return {};
  }
}

export function MonacoStudio({ githubConfigured }: { githubConfigured: boolean }) {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [selectedRepo, setSelectedRepo] = React.useState(() => {
    const o = searchParams.get('owner');
    const r = searchParams.get('repo');
    return o && r ? `${o}/${r}` : '';
  });
  const [branch, setBranch] = React.useState(searchParams.get('branch') ?? '');
  const initialPathLoadedRef = React.useRef(false);
  const [treePath, setTreePath] = React.useState('');
  const [mobileTreeOpen, setMobileTreeOpen] = React.useState(false);

  const [tabs, setTabs] = React.useState<OpenFileTab[]>([]);
  const [activePath, setActivePath] = React.useState<string | null>(null);
  const [diffMode, setDiffMode] = React.useState(false);
  const [editorTheme, setEditorTheme] = React.useState<'vs-dark' | 'vs' | 'hc-black'>('vs-dark');
  const [fontSize, setFontSize] = React.useState(14);
  const [wordWrap, setWordWrap] = React.useState(true);

  const [newFileOpen, setNewFileOpen] = React.useState(false);
  const [newFilePath, setNewFilePath] = React.useState('');
  const [newBranchOpen, setNewBranchOpen] = React.useState(false);
  const [newBranchName, setNewBranchName] = React.useState('');

  const [commitMessage, setCommitMessage] = React.useState('');
  const [commitDescription, setCommitDescription] = React.useState('');
  const [commitConfirmOpen, setCommitConfirmOpen] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [lastCommitInfo, setLastCommitInfo] = React.useState<{
    sha: string;
    htmlUrl?: string;
  } | null>(null);

  const editorRef = React.useRef<MonacoApi.editor.IStandaloneCodeEditor | null>(null);

  const reposQuery = useQuery<{ items: RepoSummary[] }>({
    queryKey: ['github-repos'],
    enabled: githubConfigured,
    queryFn: async () => {
      const res = await fetch('/api/github/repos');
      if (!res.ok) throw new Error('Failed to load repositories');
      return res.json();
    },
  });

  const effectiveRepo = selectedRepo || reposQuery.data?.items[0]?.fullName || '';

  const [owner, repo] = React.useMemo(() => {
    const parts = effectiveRepo.split('/');
    return [parts[0] ?? '', parts[1] ?? ''];
  }, [effectiveRepo]);

  const overviewQuery = useQuery<{
    repo: { defaultBranch: string };
    branches: Array<{ name: string; sha: string; protected: boolean }>;
  }>({
    queryKey: ['github-overview', owner, repo],
    enabled: githubConfigured && Boolean(owner && repo),
    queryFn: async () => {
      const res = await fetch(`/api/github/repos/${owner}/${repo}`);
      if (!res.ok) throw new Error('Failed to load repository');
      return res.json();
    },
  });

  const effectiveBranch = branch || overviewQuery.data?.repo.defaultBranch || '';

  const contentsQuery = useQuery({
    queryKey: ['studio-tree', owner, repo, effectiveBranch, treePath],
    enabled: githubConfigured && Boolean(owner && repo && effectiveBranch),
    queryFn: async () => {
      const params = new URLSearchParams({ ref: effectiveBranch, path: treePath });
      const res = await fetch(`/api/github/repos/${owner}/${repo}/contents?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to load tree');
      return res.json();
    },
  });

  const openRemoteFile = React.useCallback(
    async (filePath: string) => {
      if (!owner || !repo || !effectiveBranch) return;
      const existing = tabs.find((t) => t.path === filePath);
      if (existing) {
        setActivePath(filePath);
        setMobileTreeOpen(false);
        return;
      }

      const params = new URLSearchParams({ ref: effectiveBranch, path: filePath });
      const res = await fetch(`/api/github/repos/${owner}/${repo}/contents?${params.toString()}`);
      const data = (await res.json()) as {
        kind?: string;
        content?: string;
        message?: string;
      };
      if (!res.ok || data.kind !== 'file' || typeof data.content !== 'string') {
        notify({
          title: 'Cannot open file in editor',
          description: data.message ?? 'Only UTF-8 text files within 512 KB can be edited.',
          variant: 'warning',
        });
        return;
      }

      const drafts = loadDrafts();
      const draftKey = `${owner}/${repo}@${effectiveBranch}:${filePath}`;
      const draft = drafts[draftKey];
      const nextTab: OpenFileTab = {
        path: filePath,
        originalContent: data.content,
        content: draft ? draft.content : data.content,
        action: 'upsert',
      };

      setTabs((prev) => [...prev, nextTab]);
      setActivePath(filePath);
      setMobileTreeOpen(false);
      if (draft) {
        notify({ title: 'Restored local session draft', description: filePath });
      }
    },
    [effectiveBranch, notify, owner, repo, tabs],
  );

  // Open initial file from query param if present
  React.useEffect(() => {
    const initialFile = searchParams.get('path');
    if (
      initialFile &&
      owner &&
      repo &&
      effectiveBranch &&
      !initialPathLoadedRef.current
    ) {
      initialPathLoadedRef.current = true;
      const params = new URLSearchParams({ ref: effectiveBranch, path: initialFile });
      void fetch(`/api/github/repos/${owner}/${repo}/contents?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { kind?: string; content?: string } | null) => {
          if (data?.kind === 'file' && typeof data.content === 'string') {
            setTabs((prev) =>
              prev.some((t) => t.path === initialFile)
                ? prev
                : [
                    ...prev,
                    {
                      path: initialFile,
                      originalContent: data.content!,
                      content: data.content!,
                      action: 'upsert',
                    },
                  ],
            );
            setActivePath(initialFile);
          }
        })
        .catch(() => undefined);
    }
  }, [effectiveBranch, owner, repo, searchParams]);

  const activeTab = tabs.find((t) => t.path === activePath) ?? null;
  const dirtyTabs = React.useMemo(
    () =>
      tabs.filter(
        (t) => t.action === 'delete' || t.isNew || t.content !== t.originalContent,
      ),
    [tabs],
  );

  // Warn before unloading tab when unsaved changes exist
  React.useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyTabs.length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirtyTabs.length]);

  const updateActiveContent = (value: string) => {
    if (!activePath) return;
    setTabs((prev) =>
      prev.map((t) => (t.path === activePath ? { ...t, content: value } : t)),
    );
    try {
      const drafts = loadDrafts();
      const draftKey = `${owner}/${repo}@${effectiveBranch}:${activePath}`;
      drafts[draftKey] = { content: value, updatedAt: Date.now() };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      // Ignore storage errors
    }
  };

  const clearLocalDrafts = () => {
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      notify({ title: 'Local editor drafts cleared', variant: 'success' });
    } catch {
      // Ignore
    }
  };

  const handleCreateNewFile = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFilePath.trim().replace(/^\/+/, '');
    if (!clean) return;
    if (tabs.some((t) => t.path === clean)) {
      setActivePath(clean);
      setNewFileOpen(false);
      return;
    }
    setTabs((prev) => [
      ...prev,
      { path: clean, originalContent: '', content: '', action: 'upsert', isNew: true },
    ]);
    setActivePath(clean);
    setNewFilePath('');
    setNewFileOpen(false);
  };

  const handleStageDeleteActive = () => {
    if (!activeTab) return;
    setTabs((prev) =>
      prev.map((t) => (t.path === activeTab.path ? { ...t, action: 'delete' } : t)),
    );
  };

  const handleCreateFeatureBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    const res = await fetch(`/api/github/repos/${owner}/${repo}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newBranch: newBranchName.trim(), fromBranch: effectiveBranch }),
    });
    const b = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      notify({
        title: 'Branch creation failed',
        description: b.error?.message || 'Error',
        variant: 'error',
      });
      return;
    }
    setBranch(newBranchName.trim());
    setNewBranchName('');
    setNewBranchOpen(false);
    notify({ title: 'Switched to new feature branch', variant: 'success' });
    void queryClient.invalidateQueries({ queryKey: ['github-overview', owner, repo] });
  };

  const currentBranchObj = overviewQuery.data?.branches.find((b) => b.name === effectiveBranch);
  const isProtected =
    Boolean(currentBranchObj?.protected) ||
    DEFAULT_PROTECTED_BRANCHES.includes(
      effectiveBranch.toLowerCase() as (typeof DEFAULT_PROTECTED_BRANCHES)[number],
    );

  const handleCommitConfirmed = async () => {
    if (!owner || !repo || !effectiveBranch || !currentBranchObj?.sha) return;
    setCommitting(true);
    try {
      const changes = dirtyTabs.map((t) => ({
        path: t.path,
        action: t.action,
        content: t.action === 'upsert' ? t.content : undefined,
      }));
      const res = await fetch(`/api/github/repos/${owner}/${repo}/commits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch: effectiveBranch,
          expectedBaseSha: currentBranchObj.sha,
          message: commitMessage.trim(),
          description: commitDescription.trim() || undefined,
          changes,
        }),
      });
      const body = (await res.json()) as {
        commit?: { sha: string; htmlUrl?: string };
        error?: string | { code?: string; message?: string };
      };
      if (!res.ok) {
        const errMsg =
          typeof body.error === 'string'
            ? body.error
            : body.error?.message || 'Commit failed';
        throw new Error(errMsg);
      }

      // Reset dirty state & prune committed drafts
      setTabs((prev) =>
        prev
          .filter((t) => t.action !== 'delete')
          .map((t) => ({ ...t, originalContent: t.content, isNew: false })),
      );
      setCommitMessage('');
      setCommitDescription('');
      setCommitConfirmOpen(false);
      if (body.commit?.sha) {
        setLastCommitInfo({ sha: body.commit.sha, htmlUrl: body.commit.htmlUrl });
      }
      notify({
        title: 'Commit created on GitHub',
        description: `${effectiveBranch} @ ${body.commit?.sha.slice(0, 7) ?? ''}`,
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['github-overview', owner, repo] });
      void queryClient.invalidateQueries({ queryKey: ['studio-tree'] });
    } catch (err) {
      notify({
        title: 'Commit blocked or conflicted',
        description: err instanceof Error ? err.message : 'Refresh branch and retry.',
        variant: 'error',
      });
    } finally {
      setCommitting(false);
    }
  };

  if (!githubConfigured) {
    return (
      <div className="flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Code Studio</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Browser-based Monaco code editor with multi-file staging and protected-branch safety.
          </p>
        </div>
        <IntegrationBanner
          title="GitHub App Required for Code Studio"
          description="Connect your GitHub App to browse repository files, stage multi-file edits, inspect diffs, and commit safely to feature branches."
          missingVars={[
            'GITHUB_APP_ID',
            'GITHUB_APP_INSTALLATION_ID',
            'GITHUB_APP_PRIVATE_KEY_BASE64',
          ]}
        />
      </div>
    );
  }

  const renderTreePanel = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs font-semibold text-foreground">Explorer</span>
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="New file"
            onClick={() => setNewFileOpen(true)}
          >
            <FilePlus2 className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Refresh repository tree"
            onClick={() => void contentsQuery.refetch()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {treePath ? (
        <button
          type="button"
          onClick={() => {
            const parts = treePath.split('/');
            parts.pop();
            setTreePath(parts.join('/'));
          }}
          className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-left text-xs text-primary hover:bg-surface-subtle"
        >
          <FolderOpen className="size-3.5" aria-hidden="true" />
          <span>.. (parent)</span>
        </button>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {contentsQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : contentsQuery.data?.kind === 'directory' ? (
          <ul className="flex flex-col gap-0.5 text-xs">
            {contentsQuery.data.entries.map(
              (entry: { name: string; path: string; type: string }) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    onClick={() => {
                      if (entry.type === 'dir') setTreePath(entry.path);
                      else void openRemoteFile(entry.path);
                    }}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors ${
                      activePath === entry.path
                        ? 'bg-accent-soft text-accent-soft-foreground'
                        : 'text-foreground hover:bg-surface-subtle'
                    }`}
                  >
                    {entry.type === 'dir' ? (
                      <Folder className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    ) : (
                      <FileCode2
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{entry.name}</span>
                  </button>
                </li>
              ),
            )}
          </ul>
        ) : (
          <p className="p-3 text-xs text-muted-foreground">Select a repository and branch.</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Studio Header Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileTreeOpen(true)}
            aria-label="Open file tree"
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </Button>

          <Select
            value={effectiveRepo}
            onValueChange={(v) => {
              setSelectedRepo(v);
              setBranch('');
              setTreePath('');
              setTabs([]);
              setActivePath(null);
            }}
          >
            <SelectTrigger className="w-52" aria-label="Select repository">
              <SelectValue placeholder="Choose repository" />
            </SelectTrigger>
            <SelectContent>
              {(reposQuery.data?.items ?? []).map((r) => (
                <SelectItem key={r.id} value={r.fullName}>
                  {r.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={effectiveBranch} onValueChange={setBranch}>
            <SelectTrigger className="w-40" aria-label="Select working branch">
              <GitBranch className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <SelectValue placeholder="Branch" />
            </SelectTrigger>
            <SelectContent>
              {(overviewQuery.data?.branches ?? []).map((b) => (
                <SelectItem key={b.name} value={b.name}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button variant="outline" size="sm" onClick={() => setNewBranchOpen(true)}>
            New Branch
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Undo edit"
            onClick={() => editorRef.current?.trigger('toolbar', 'undo', null)}
          >
            <Undo2 className="size-4" aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Redo edit"
            onClick={() => editorRef.current?.trigger('toolbar', 'redo', null)}
          >
            <Redo2 className="size-4" aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Find in file"
            onClick={() => editorRef.current?.getAction('actions.find')?.run()}
          >
            <Search className="size-4" aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant={wordWrap ? 'secondary' : 'ghost'}
            aria-label="Toggle word wrap"
            onClick={() => setWordWrap((w) => !w)}
          >
            <WrapText className="size-4" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant={diffMode ? 'secondary' : 'outline'}
            onClick={() => setDiffMode((d) => !d)}
          >
            <FileDiff className="size-4" aria-hidden="true" />
            <span>Diff</span>
          </Button>
          <Select
            value={editorTheme}
            onValueChange={(v) => setEditorTheme(v as 'vs-dark' | 'vs' | 'hc-black')}
          >
            <SelectTrigger className="h-8 w-28 text-xs" aria-label="Editor theme">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="vs-dark">Dark</SelectItem>
              <SelectItem value="vs">Light</SelectItem>
              <SelectItem value="hc-black">High Contrast</SelectItem>
            </SelectContent>
          </Select>
          <Select value={String(fontSize)} onValueChange={(v) => setFontSize(Number(v))}>
            <SelectTrigger className="h-8 w-20 text-xs" aria-label="Editor font size">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[12, 13, 14, 15, 16, 18, 20].map((sz) => (
                <SelectItem key={sz} value={String(sz)}>
                  {sz}px
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="ghost" onClick={clearLocalDrafts}>
            Clear Drafts
          </Button>
        </div>
      </div>

      {/* Protected branch warning */}
      {effectiveBranch && isProtected ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning-soft px-4 py-2.5 text-sm text-warning-foreground"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>
              Branch <strong className="font-mono">{effectiveBranch}</strong> is protected. Create a feature
              branch to commit changes safely.
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={() => setNewBranchOpen(true)}>
            Create Feature Branch
          </Button>
        </div>
      ) : null}

      {/* Main Editor Grid */}
      <div className="grid min-h-[560px] overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="hidden border-r border-border lg:block">{renderTreePanel()}</aside>

        <div className="flex min-w-0 flex-col">
          {/* Open File Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-surface-subtle/50 px-2 py-1.5">
            {tabs.length === 0 ? (
              <span className="px-2 py-1 text-xs text-muted-foreground">
                Select a file from the explorer or create a new file
              </span>
            ) : (
              tabs.map((tabItem) => {
                const isDirty =
                  tabItem.action === 'delete' ||
                  tabItem.isNew ||
                  tabItem.content !== tabItem.originalContent;
                const isActive = tabItem.path === activePath;
                return (
                  <div
                    key={tabItem.path}
                    className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                      isActive
                        ? 'border-border-strong bg-surface font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:bg-surface'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActivePath(tabItem.path)}
                      className="max-w-44 truncate"
                    >
                      {tabItem.path.split('/').pop()}
                    </button>
                    {isDirty ? (
                      <Badge variant={tabItem.action === 'delete' ? 'destructive' : 'warning'}>
                        {tabItem.action === 'delete' ? 'del' : 'mod'}
                      </Badge>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Close ${tabItem.path}`}
                      onClick={() => {
                        setTabs((prev) => prev.filter((t) => t.path !== tabItem.path));
                        if (activePath === tabItem.path) {
                          setActivePath(tabs.find((t) => t.path !== tabItem.path)?.path ?? null);
                        }
                      }}
                      className="rounded p-0.5 hover:bg-surface-subtle"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Monaco Surface */}
          <div className="relative min-h-[420px] flex-1">
            {!activeTab ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
                <FileCode2 className="size-10" aria-hidden="true" />
                <p>Open any repository text file to edit with Monaco, or create a new file.</p>
                <p className="text-xs">
                  Local session drafts are retained for 7 days. Source files are treated strictly as
                  untrusted text and never executed on Vercel.
                </p>
              </div>
            ) : activeTab.action === 'delete' ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-3 p-6 text-center">
                <AlertTriangle className="size-8 text-destructive" aria-hidden="true" />
                <p className="text-sm font-medium">
                  Staged for deletion: <code className="font-mono">{activeTab.path}</code>
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setTabs((prev) =>
                      prev.map((t) =>
                        t.path === activeTab.path ? { ...t, action: 'upsert' } : t,
                      ),
                    )
                  }
                >
                  Undo Deletion
                </Button>
              </div>
            ) : diffMode ? (
              <MonacoDiffEditor
                height="480px"
                theme={editorTheme}
                language={detectLanguage(activeTab.path)}
                original={activeTab.originalContent}
                modified={activeTab.content}
                options={{
                  readOnly: true,
                  fontSize,
                  minimap: { enabled: false },
                  renderSideBySide: false,
                }}
              />
            ) : (
              <MonacoEditor
                height="480px"
                theme={editorTheme}
                path={activeTab.path}
                language={detectLanguage(activeTab.path)}
                value={activeTab.content}
                onChange={(val) => updateActiveContent(val ?? '')}
                onMount={(editor) => {
                  editorRef.current = editor;
                }}
                options={{
                  fontSize,
                  wordWrap: wordWrap ? 'on' : 'off',
                  lineNumbers: 'on',
                  folding: true,
                  minimap: { enabled: false },
                  automaticLayout: true,
                  scrollBeyondLastLine: false,
                  tabSize: 2,
                }}
              />
            )}
          </div>

          {/* Commit Staging Bar */}
          <div className="flex flex-col gap-2 border-t border-border bg-surface-subtle/40 p-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              {activeTab && activeTab.action !== 'delete' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleStageDeleteActive}
                  title="Stage active file for deletion"
                >
                  <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                  <span>Delete File</span>
                </Button>
              ) : null}
              <Badge variant="secondary" className="tabular-nums">
                {dirtyTabs.length} staged
              </Badge>
            </div>
            <Input
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              placeholder="Commit message (e.g. feat: update readme notes)…"
              aria-label="Commit message"
              className="flex-1"
            />
            <Button
              disabled={dirtyTabs.length === 0 || !commitMessage.trim() || isProtected}
              onClick={() => setCommitConfirmOpen(true)}
            >
              <GitCommit className="size-4" aria-hidden="true" />
              <span>Review & Commit</span>
            </Button>
            {lastCommitInfo ? (
              <a
                href={
                  lastCommitInfo.htmlUrl ??
                  `https://github.com/${owner}/${repo}/commit/${lastCommitInfo.sha}`
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs text-primary hover:underline"
              >
                <span>{lastCommitInfo.sha.slice(0, 7)}</span>
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>
      </div>

      {/* Mobile File Tree Drawer */}
      <Dialog open={mobileTreeOpen} onOpenChange={setMobileTreeOpen}>
        <DialogContent className="h-[80dvh] max-w-sm p-0">
          <DialogTitle className="sr-only">Repository File Explorer</DialogTitle>
          {renderTreePanel()}
        </DialogContent>
      </Dialog>

      {/* New File Dialog */}
      <Dialog open={newFileOpen} onOpenChange={setNewFileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New File</DialogTitle>
            <DialogDescription>
              Specify the repository-relative path for your new file.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateNewFile} className="flex flex-col gap-3">
            <Label htmlFor="studio-new-file">File Path</Label>
            <Input
              id="studio-new-file"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="docs/notes.md…"
              required
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewFileOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create Tab</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Feature Branch Dialog */}
      <Dialog open={newBranchOpen} onOpenChange={setNewBranchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Feature Branch</DialogTitle>
            <DialogDescription>Creating branch from {effectiveBranch}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateFeatureBranch} className="flex flex-col gap-3">
            <Label htmlFor="studio-branch-name">Branch Name</Label>
            <Input
              id="studio-branch-name"
              value={newBranchName}
              onChange={(e) => setNewBranchName(e.target.value)}
              placeholder="feat/workspace-edits…"
              required
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewBranchOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create & Switch</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Commit Preview & Explicit Confirmation */}
      <Dialog open={commitConfirmOpen} onOpenChange={setCommitConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Atomic GitHub Commit</DialogTitle>
            <DialogDescription>
              Review target repository, branch, base commit, and changed files before pushing.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 text-xs">
            <div className="rounded-lg bg-surface-subtle p-3">
              <p>
                <strong>Repository:</strong> {effectiveRepo}
              </p>
              <p>
                <strong>Branch:</strong> {effectiveBranch} (base{' '}
                <code className="font-mono">{currentBranchObj?.sha.slice(0, 7) ?? '—'}</code>)
              </p>
              <p>
                <strong>Message:</strong> {commitMessage}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="studio-commit-desc" className="text-xs">
                Optional description
              </Label>
              <Textarea
                id="studio-commit-desc"
                rows={2}
                value={commitDescription}
                onChange={(e) => setCommitDescription(e.target.value)}
                placeholder="Additional details for this commit..."
                className="text-xs"
              />
            </div>
            <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-border p-2.5">
              {dirtyTabs.map((t) => (
                <li key={t.path} className="flex items-center justify-between font-mono">
                  <span className="truncate">{t.path}</span>
                  <Badge variant={t.action === 'delete' ? 'destructive' : 'secondary'}>
                    {t.action === 'delete' ? 'delete' : t.isNew ? 'add' : 'modify'}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCommitConfirmOpen(false)}>
              Cancel
            </Button>
            <Button disabled={committing} onClick={() => void handleCommitConfirmed()}>
              <Check className="size-4" aria-hidden="true" />
              <span>{committing ? 'Committing…' : 'Push Atomic Commit'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
