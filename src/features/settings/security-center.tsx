'use client';

import * as React from 'react';
import { signOut } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound, LogOut, ShieldCheck, Trash2 } from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast-provider';
import { formatDateTime } from '@/lib/utils';

interface SecurityPayload {
  session: {
    email: string;
    googleSubBound: boolean;
    sessionGeneration: number;
    authTimeIso: string;
    jtiPrefix: string;
  };
  recentRevocations: Array<{ jti: string; reason: string; revoked_at: string }>;
}

export function SecurityCenter() {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [revokeAllOpen, setRevokeAllOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const { data, isLoading } = useQuery<SecurityPayload>({
    queryKey: ['security-center'],
    queryFn: async () => {
      const res = await fetch('/api/settings/security');
      if (!res.ok) throw new Error('Failed to load security status');
      return res.json();
    },
  });

  const runAction = async (
    action: 'revoke_current_session' | 'revoke_all_sessions' | 'cleanup_staging' | 'prune_audit_logs',
  ) => {
    setBusy(true);
    try {
      const res = await fetch('/api/settings/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const b = (await res.json()) as {
        cleanedCount?: number;
        prunedRows?: number;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(b.error?.message || 'Security action failed');

      if (action === 'revoke_all_sessions' || action === 'revoke_current_session') {
        await signOut({ callbackUrl: '/login' });
        return;
      }

      if (action === 'cleanup_staging') {
        notify({
          title: 'Staging cleanup completed',
          description: `Cleaned ${b.cleanedCount ?? 0} expired upload session(s).`,
          variant: 'success',
        });
      } else if (action === 'prune_audit_logs') {
        notify({
          title: 'Audit retention applied',
          description: `Removed ${b.prunedRows ?? 0} expired audit entries.`,
          variant: 'success',
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['security-center'] });
    } catch (err) {
      notify({
        title: 'Security action failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
      setRevokeAllOpen(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Security Center</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Manage active session generations, Google OIDC subject binding, metadata backups, and
          storage hygiene.
        </p>
      </div>

      {isLoading || !data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-secondary" aria-hidden="true" />
                  <span>Current Session & Access Posture</span>
                </CardTitle>
                <CardDescription>
                  Verified owner allowlist enforced on every server page, API route, and Server
                  Action.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <dl className="grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Authorized Owner</dt>
                    <dd className="mt-0.5 truncate font-medium text-foreground">
                      {data.session.email}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Google Subject Bound</dt>
                    <dd className="mt-0.5 font-medium">
                      <Badge variant={data.session.googleSubBound ? 'success' : 'warning'}>
                        {data.session.googleSubBound ? 'Bound' : 'Email-only'}
                      </Badge>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Session Generation</dt>
                    <dd className="mt-0.5 font-mono font-medium">
                      #{data.session.sessionGeneration} ({data.session.jtiPrefix}…)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Authenticated At</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">
                      {formatDateTime(data.session.authTimeIso)}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
                  <strong className="text-foreground">Owner Account Security:</strong> Keep Google
                  2-Step Verification enabled on your Google account. Bhargav Workspace does not
                  query Google MFA status directly.
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void runAction('revoke_current_session')}
                  >
                    <LogOut className="size-3.5" aria-hidden="true" />
                    <span>Revoke This Session</span>
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => setRevokeAllOpen(true)}
                  >
                    <KeyRound className="size-3.5" aria-hidden="true" />
                    <span>Revoke All Active Sessions</span>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Backup, Recovery & Maintenance</CardTitle>
                <CardDescription>
                  Export workspace metadata without secrets, or run storage & log cleanup.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-xs">
                <p className="text-muted-foreground">
                  Metadata exports include folders, files, checksums, certificates, resumes, and
                  portfolio entries. API tokens and signed URLs are never included. For full R2
                  object backups, run <code className="font-mono">pnpm backup:export</code> locally.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href="/api/settings/security?export=metadata">
                      <Download className="size-3.5" aria-hidden="true" />
                      <span>Download Metadata Backup JSON</span>
                    </a>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void runAction('cleanup_staging')}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>Clean Expired Staging Uploads</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void runAction('prune_audit_logs')}
                  >
                    <span>Prune Old Audit Logs</span>
                  </Button>
                </div>
                <p className="text-muted-foreground">
                  Sensitive documents (government IDs, marksheets) should additionally be backed up
                  offline in an encrypted archive. See <code className="font-mono">docs/BACKUP-RECOVERY.md</code>.
                </p>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <ConfirmActionDialog
        open={revokeAllOpen}
        onOpenChange={setRevokeAllOpen}
        title="Revoke all active sessions?"
        description="Increments your durable session generation in Cloudflare D1, immediately invalidating every active browser session including this one."
        confirmLabel="Revoke All Sessions"
        destructive
        busy={busy}
        onConfirm={() => runAction('revoke_all_sessions')}
      />
    </div>
  );
}
