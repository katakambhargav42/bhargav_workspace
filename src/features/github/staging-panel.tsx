'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GitCommit,
  Layers,
  Lock,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-provider';
import { formatBytes } from '@/lib/utils';
import type { StagedFileChange } from '@/server/github/safety';

export interface StagedOperationItem {
  id: string;
  change: StagedFileChange;
  label: string;
  sizeBytes?: number;
  affectedCount?: number;
  isBinary?: boolean;
}

export interface StagingPanelProps {
  owner: string;
  repo: string;
  repoPrivate: boolean;
  branch: string;
  branchSha: string;
  destinationDir: string;
  isProtectedBranch: boolean;
  items: StagedOperationItem[];
  lastCommit?: { sha: string; htmlUrl: string; message: string } | null;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  onCreateFeatureBranch?: () => void;
  onCommitSuccess: (result: { sha: string; htmlUrl: string; message: string }) => void;
}

export function StagingPanel({
  owner,
  repo,
  repoPrivate,
  branch,
  branchSha,
  destinationDir,
  isProtectedBranch,
  items,
  lastCommit,
  onRemoveItem,
  onClearAll,
  onCreateFeatureBranch,
  onCommitSuccess,
}: StagingPanelProps) {
  const { notify } = useToast();
  const [commitMessage, setCommitMessage] = React.useState('');
  const [commitDescription, setCommitDescription] = React.useState('');
  const [committing, setCommitting] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  if (items.length === 0 && !lastCommit) {
    return null;
  }

  const addedCount = items.filter(
    (i) => i.change.action === 'upsert' || i.change.action === 'copy',
  ).length;
  const movedCount = items.filter(
    (i) => i.change.action === 'rename' || i.change.action === 'rename_folder',
  ).length;
  const deletedCount = items.filter(
    (i) => i.change.action === 'delete' || i.change.action === 'delete_folder',
  ).length;
  const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes ?? 0), 0);
  const hasDeletes = deletedCount > 0;

  const suggestedMessage =
    items.length === 1
      ? items[0]!.label
      : `Apply ${items.length} repository change${items.length === 1 ? '' : 's'}`;

  const effectiveMessage = commitMessage.trim() || suggestedMessage;

  const executeCommit = async () => {
    if (isProtectedBranch || items.length === 0 || !branchSha) return;
    setCommitting(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/github/repos/${owner}/${repo}/commits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch,
          expectedBaseSha: branchSha,
          message: effectiveMessage,
          description: commitDescription.trim() || undefined,
          changes: items.map((i) => i.change),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        code?: string;
        commit?: { sha: string; message: string; htmlUrl: string; filesCommitted: number };
      };
      if (!res.ok || !json.commit) {
        if (res.status === 409) {
          setErrorMessage(
            json.error ??
              'Branch changed on GitHub while staging. Refresh repository files and review again.',
          );
          return;
        }
        throw new Error(json.error ?? 'Failed to commit staged changes');
      }

      setCommitMessage('');
      setCommitDescription('');
      notify({
        title: 'Changes committed & pushed',
        description: `Commit ${json.commit.sha.slice(0, 7)} applied to ${branch}.`,
        variant: 'success',
      });
      onCommitSuccess({
        sha: json.commit.sha,
        htmlUrl: json.commit.htmlUrl,
        message: json.commit.message,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Commit failed');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <>
      <Card className="border-primary/30">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="size-4 text-primary" aria-hidden="true" />
                <span>Staging &amp; Commit</span>
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                <span className="font-mono text-foreground">{owner}/{repo}</span> • branch{' '}
                <span className="font-mono text-foreground">{branch}</span> • folder{' '}
                <span className="font-mono text-foreground">
                  {destinationDir ? `${destinationDir}/` : '/'}
                </span>
              </CardDescription>
            </div>
            {items.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                {addedCount > 0 ? <Badge variant="default">Added: {addedCount}</Badge> : null}
                {movedCount > 0 ? <Badge variant="warning">Moved/Renamed: {movedCount}</Badge> : null}
                {deletedCount > 0 ? <Badge variant="destructive">Deleted: {deletedCount}</Badge> : null}
                <Badge variant="outline">{items.length} staged ({formatBytes(totalBytes)})</Badge>
              </div>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {lastCommit ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-accent-soft/50 px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="font-medium text-foreground">Last commit pushed:</span>
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-foreground">
                  {lastCommit.sha.slice(0, 7)}
                </code>
                <span className="text-muted-foreground">{lastCommit.message}</span>
              </div>
              <a
                href={lastCommit.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Open commit on GitHub
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
          ) : null}

          {items.length > 0 ? (
            <>
              {!repoPrivate ? (
                <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
                  <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  <span>Public repository: committed changes will be publicly visible.</span>
                </div>
              ) : null}

              {isProtectedBranch ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
                  <div className="flex items-center gap-2">
                    <Lock className="size-4 shrink-0 text-warning" aria-hidden="true" />
                    <span>
                      Branch <strong className="font-mono">{branch}</strong> is protected.
                    </span>
                  </div>
                  {onCreateFeatureBranch ? (
                    <Button size="sm" variant="outline" onClick={onCreateFeatureBranch}>
                      <GitBranch className="size-3.5" aria-hidden="true" />
                      Create Feature Branch
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                {items.map((item) => {
                  const actionVariant =
                    item.change.action === 'delete' || item.change.action === 'delete_folder'
                      ? 'destructive'
                      : item.change.action === 'rename' || item.change.action === 'rename_folder'
                        ? 'warning'
                        : 'default';

                  return (
                    <li key={item.id} className="space-y-1.5 px-3 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Badge variant={actionVariant}>{item.change.action}</Badge>
                          <span className="truncate font-mono font-medium text-foreground">
                            {item.change.previousPath || item.change.sourcePath
                              ? `${item.change.previousPath ?? item.change.sourcePath} -> ${item.change.path}`
                              : item.change.path}
                          </span>
                          {item.isBinary ? <Badge variant="outline">Binary</Badge> : null}
                          {typeof item.affectedCount === 'number' ? (
                            <Badge variant="outline">{item.affectedCount} file(s)</Badge>
                          ) : null}
                          {typeof item.sizeBytes === 'number' && item.sizeBytes > 0 ? (
                            <span className="text-muted-foreground tabular-nums">
                              {formatBytes(item.sizeBytes)}
                            </span>
                          ) : null}
                        </div>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Unstage ${item.change.path}`}
                          onClick={() => onRemoveItem(item.id)}
                        >
                          <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      </div>
                      {item.change.action === 'upsert' &&
                      item.change.encoding !== 'base64' &&
                      typeof item.change.content === 'string' &&
                      item.change.content.length > 0 ? (
                        <pre className="max-h-24 overflow-auto rounded border border-border bg-surface-subtle p-2 font-mono text-[11px] leading-snug text-foreground">
                          {item.change.content.slice(0, 600)}
                        </pre>
                      ) : null}
                    </li>
                  );
                })}
              </ul>

              {errorMessage ? (
                <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive-soft px-3 py-2 text-xs text-destructive-foreground">
                  <ShieldAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="staged-commit-msg">Commit message</Label>
                  <Input
                    id="staged-commit-msg"
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    placeholder={suggestedMessage}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="staged-commit-desc">Optional description</Label>
                  <Textarea
                    id="staged-commit-desc"
                    rows={1}
                    value={commitDescription}
                    onChange={(e) => setCommitDescription(e.target.value)}
                    placeholder="Additional context for the commit log..."
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={onClearAll}>
                  Clear Staged
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isProtectedBranch || committing || !branchSha}
                  onClick={() => setConfirmOpen(true)}
                >
                  <GitCommit className="size-3.5" aria-hidden="true" />
                  {committing ? 'Pushing…' : 'Commit & Push'}
                </Button>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={hasDeletes ? 'Confirm commit including deletions?' : 'Commit staged changes?'}
        description={`Push ${items.length} staged operation(s) to ${owner}/${repo} on branch "${branch}".${
          hasDeletes ? ' Deleted files or folders will be removed from this branch commit.' : ''
        }`}
        confirmLabel="Commit & Push"
        destructive={hasDeletes}
        busy={committing}
        onConfirm={() => {
          setConfirmOpen(false);
          void executeCommit();
        }}
      />
    </>
  );
}
