'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, RefreshCw, Rocket, RotateCw, Terminal } from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { IntegrationBanner } from '@/components/shared/integration-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast-provider';
import { formatDateTime } from '@/lib/utils';
import type { VercelDeploymentSummary, VercelProjectSummary } from '@/server/vercel/service';

export function DeploymentCenter({ vercelConfigured }: { vercelConfigured: boolean }) {
  const { notify } = useToast();
  const [inspectDeploymentId, setInspectDeploymentId] = React.useState<string | null>(null);
  const [redeployTarget, setRedeployTarget] = React.useState<VercelDeploymentSummary | null>(null);
  const [busy, setBusy] = React.useState(false);

  const deploymentsQuery = useQuery<{
    projects: VercelProjectSummary[];
    deployments: VercelDeploymentSummary[];
    redeployEnabled: boolean;
  }>({
    queryKey: ['vercel-deployments'],
    enabled: vercelConfigured,
    // Bounded 60s refresh only while screen is active and visible
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await fetch('/api/vercel/deployments');
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(b.error?.message || 'Failed to load Vercel deployments');
      }
      return res.json();
    },
  });

  const logsQuery = useQuery<{
    id: string;
    state: string;
    events: Array<{ type: string; created: number | null; text: string }>;
  }>({
    queryKey: ['vercel-deployment-logs', inspectDeploymentId],
    enabled: Boolean(inspectDeploymentId),
    queryFn: async () => {
      const res = await fetch(
        `/api/vercel/deployments?deploymentId=${encodeURIComponent(inspectDeploymentId!)}`,
      );
      if (!res.ok) throw new Error('Failed to load build events');
      return res.json();
    },
  });

  const handleConfirmRedeploy = async () => {
    if (!redeployTarget) return;
    setBusy(true);
    try {
      const res = await fetch('/api/vercel/deployments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deploymentId: redeployTarget.uid,
          projectName: redeployTarget.name,
          projectId: redeployTarget.projectId,
        }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Redeploy failed');
      setRedeployTarget(null);
      notify({
        title: 'Redeploy requested',
        description: 'Build status will update once Vercel confirms completion.',
        variant: 'success',
      });
      void deploymentsQuery.refetch();
    } catch (err) {
      notify({
        title: 'Redeploy failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Deployment Center
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Allowlisted Vercel projects, production/preview status, git commit lineage, and scrubbed
            build events.
          </p>
        </div>
        {vercelConfigured ? (
          <Button
            variant="outline"
            onClick={() => void deploymentsQuery.refetch()}
            disabled={deploymentsQuery.isFetching}
          >
            <RefreshCw
              className={`size-4 ${deploymentsQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
        ) : null}
      </div>

      {!vercelConfigured ? (
        <IntegrationBanner
          title="Vercel REST API Not Configured"
          description="Monitor your allowlisted Vercel projects by configuring a server-side Vercel API token and explicit project allowlist."
          missingVars={['VERCEL_API_TOKEN', 'VERCEL_ALLOWED_PROJECT_IDS']}
          docsHint="Read-only by default. See docs/VERCEL-DEPLOYMENT.md"
        />
      ) : deploymentsQuery.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : deploymentsQuery.isError ? (
        <IntegrationBanner
          variant="error"
          title="Vercel API error"
          description={
            deploymentsQuery.error instanceof Error
              ? deploymentsQuery.error.message
              : 'Unable to fetch deployments.'
          }
          onRetry={() => void deploymentsQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {deploymentsQuery.data?.projects.map((proj) => (
              <Card key={proj.id}>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between">
                    <span>{proj.name}</span>
                    <Badge variant="secondary">{proj.framework ?? 'nextjs'}</Badge>
                  </CardTitle>
                  <CardDescription className="font-mono text-xs">{proj.id}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Environment</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="hidden px-4 py-2.5 md:table-cell">Git Commit</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Created</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(deploymentsQuery.data?.deployments ?? []).map((dep) => (
                  <tr key={dep.uid} className="hover:bg-surface-subtle/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{dep.name}</p>
                      {dep.url ? (
                        <a
                          href={dep.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-primary hover:underline"
                        >
                          {dep.url.replace('https://', '')}
                        </a>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={dep.target === 'production' ? 'default' : 'outline'}>
                        {dep.target === 'production' ? 'Production' : 'Preview'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          dep.state === 'READY'
                            ? 'success'
                            : dep.state === 'ERROR' || dep.state === 'CANCELED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {dep.state}
                      </Badge>
                    </td>
                    <td className="hidden max-w-xs px-4 py-3 text-xs md:table-cell">
                      <p className="truncate font-medium text-foreground">
                        {dep.gitCommitMessage ?? '—'}
                      </p>
                      <p className="font-mono text-muted-foreground">
                        {dep.gitBranch ?? '—'}{' '}
                        {dep.gitCommitSha ? `· ${dep.gitCommitSha.slice(0, 7)}` : ''}
                      </p>
                    </td>
                    <td className="hidden px-4 py-3 text-xs text-muted-foreground tabular-nums sm:table-cell">
                      {formatDateTime(new Date(dep.createdAt))}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setInspectDeploymentId(dep.uid)}
                        >
                          <Terminal className="size-3.5" aria-hidden="true" />
                          <span>Logs</span>
                        </Button>
                        {deploymentsQuery.data?.redeployEnabled ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRedeployTarget(dep)}
                          >
                            <RotateCw className="size-3.5" aria-hidden="true" />
                            <span>Redeploy</span>
                          </Button>
                        ) : null}
                        <Button size="icon-sm" variant="ghost" asChild>
                          <a
                            href={dep.inspectorUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Inspect ${dep.name} on Vercel`}
                          >
                            <ExternalLink className="size-3.5" aria-hidden="true" />
                          </a>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Dialog
        open={Boolean(inspectDeploymentId)}
        onOpenChange={(o) => !o && setInspectDeploymentId(null)}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Rocket className="size-4 text-primary" aria-hidden="true" />
              <span>Deployment Build Events</span>
            </DialogTitle>
            <DialogDescription>
              Read-only build events scrubbed of secret tokens. Environment variable values are
              never exposed.
            </DialogDescription>
          </DialogHeader>
          {logsQuery.isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-surface-subtle p-3 font-mono text-xs">
              {(logsQuery.data?.events ?? [])
                .map((e) => `${e.created ? new Date(e.created).toISOString() : ''} ${e.text}`)
                .join('\n') || 'No build event lines returned.'}
            </pre>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(redeployTarget)}
        onOpenChange={(o) => !o && setRedeployTarget(null)}
        title={`Trigger Vercel redeploy for ${redeployTarget?.name ?? ''}?`}
        description="Creates a new deployment from the selected build snapshot on Vercel."
        confirmLabel="Trigger Redeploy"
        busy={busy}
        onConfirm={handleConfirmRedeploy}
      />
    </div>
  );
}
