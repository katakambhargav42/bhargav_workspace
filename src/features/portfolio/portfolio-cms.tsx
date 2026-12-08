'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-provider';
import { PORTFOLIO_SECTIONS } from '@/lib/constants';
import { formatDateTime } from '@/lib/utils';
import type { PortfolioContentRecord, PortfolioVersionRecord } from '@/types/workspace';

export function PortfolioCms() {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [sectionFilter, setSectionFilter] = React.useState<string>('ALL');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<PortfolioContentRecord | null>(null);

  const [sectionKey, setSectionKey] = React.useState<string>('projects');
  const [itemKey, setItemKey] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [sortOrder, setSortOrder] = React.useState(0);
  const [approved, setApproved] = React.useState(false);
  const [payloadJsonText, setPayloadJsonText] = React.useState('{\n  "description": ""\n}');

  const [publishConfirmOpen, setPublishConfirmOpen] = React.useState(false);
  const [publishSummary, setPublishSummary] = React.useState('');
  const [rollbackTarget, setRollbackTarget] = React.useState<PortfolioVersionRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<PortfolioContentRecord | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const { data, isLoading } = useQuery<{
    items: PortfolioContentRecord[];
    versions: PortfolioVersionRecord[];
  }>({
    queryKey: ['portfolio-cms'],
    queryFn: async () => {
      const res = await fetch('/api/portfolio');
      if (!res.ok) throw new Error('Failed to load portfolio items');
      return res.json();
    },
  });

  const publicPreviewQuery = useQuery({
    queryKey: ['portfolio-public-preview'],
    enabled: previewOpen,
    queryFn: async () => {
      const res = await fetch('/api/public/v1/portfolio');
      return res.json();
    },
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['portfolio-cms'] });

  const openCreate = () => {
    setEditing(null);
    setSectionKey(sectionFilter !== 'ALL' ? sectionFilter : 'projects');
    setItemKey('');
    setTitle('');
    setSortOrder((data?.items.length ?? 0) + 1);
    setApproved(false);
    setPayloadJsonText(
      JSON.stringify(
        {
          headline: '',
          description: '',
          url: '',
          techStack: [],
        },
        null,
        2,
      ),
    );
    setFormOpen(true);
  };

  const openEdit = (item: PortfolioContentRecord) => {
    setEditing(item);
    setSectionKey(item.sectionKey);
    setItemKey(item.itemKey);
    setTitle(item.title);
    setSortOrder(item.sortOrder);
    setApproved(item.isApprovedForPublic);
    setPayloadJsonText(JSON.stringify(item.draftPayload, null, 2));
    setFormOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    let parsedPayload: Record<string, unknown>;
    try {
      parsedPayload = JSON.parse(payloadJsonText) as Record<string, unknown>;
      if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) {
        throw new Error('Payload must be a JSON object');
      }
    } catch (err) {
      notify({
        title: 'Invalid JSON payload',
        description: err instanceof Error ? err.message : 'Check JSON syntax',
        variant: 'error',
      });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/portfolio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editing?.id,
          sectionKey,
          itemKey,
          title,
          sortOrder: Number(sortOrder),
          draftPayload: parsedPayload,
          isApprovedForPublic: approved,
        }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Save failed');
      setFormOpen(false);
      notify({ title: 'Portfolio draft saved', variant: 'success' });
      refresh();
    } catch (err) {
      notify({
        title: 'Could not save portfolio item',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/portfolio/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changeSummary: publishSummary || undefined }),
      });
      const b = (await res.json()) as {
        versionNumber?: number;
        publishedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(b.error?.message || 'Publish failed');
      setPublishConfirmOpen(false);
      setPublishSummary('');
      notify({
        title: `Published snapshot v${b.versionNumber ?? ''}`,
        description: `${b.publishedCount ?? 0} approved item(s) live at /api/public/v1/portfolio`,
        variant: 'success',
      });
      refresh();
    } catch (err) {
      notify({
        title: 'Publish failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!rollbackTarget) return;
    setBusy(true);
    try {
      const res = await fetch('/api/portfolio/publish', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId: rollbackTarget.id }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Rollback failed');
      setRollbackTarget(null);
      notify({ title: 'Portfolio rolled back', variant: 'success' });
      refresh();
    } catch (err) {
      notify({
        title: 'Rollback failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/portfolio?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      setDeleteTarget(null);
      notify({ title: 'Portfolio item deleted', variant: 'success' });
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const items = (data?.items ?? []).filter(
    (item) => sectionFilter === 'ALL' || item.sectionKey === sectionFilter,
  );
  const approvedCount = (data?.items ?? []).filter((i) => i.isApprovedForPublic).length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Portfolio CMS</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Manage structured portfolio content with draft/published separation, approval flags,
            version snapshots, and read-only delivery via{' '}
            <code className="font-mono">/api/public/v1/portfolio</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setPreviewOpen(true)}>
            <Eye className="size-4" aria-hidden="true" />
            <span>Public API Preview</span>
          </Button>
          <Button
            variant="teal"
            disabled={approvedCount === 0}
            onClick={() => setPublishConfirmOpen(true)}
          >
            <Globe className="size-4" aria-hidden="true" />
            <span>Publish Approved ({approvedCount})</span>
          </Button>
          <Button onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            <span>New Entry</span>
          </Button>
        </div>
      </div>

      {/* Section Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={sectionFilter} onValueChange={setSectionFilter}>
          <SelectTrigger className="w-56" aria-label="Filter portfolio section">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Sections</SelectItem>
            {PORTFOLIO_SECTIONS.map((sec) => (
              <SelectItem key={sec} value={sec}>
                {sec}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" asChild>
          <a href="/api/public/v1/portfolio" target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-3.5" aria-hidden="true" />
            <span>Open Public JSON</span>
          </a>
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-12 text-center text-sm text-muted-foreground">
          No portfolio entries yet. Create structured entries for profile, projects, skills,
          experience, education, certifications, social links, or SEO.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => (
            <Card key={item.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">{item.sectionKey}</Badge>
                      <Badge variant={item.status === 'published' ? 'success' : 'outline'}>
                        {item.status}
                      </Badge>
                      {item.isApprovedForPublic ? (
                        <Badge variant="default">Public Approved</Badge>
                      ) : null}
                    </div>
                    <CardTitle className="mt-2">{item.title}</CardTitle>
                    <CardDescription className="font-mono text-xs">
                      key: {item.itemKey} · order: {item.sortOrder}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit ${item.title}`}
                      onClick={() => openEdit(item)}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <pre className="max-h-36 overflow-auto rounded-lg bg-surface-subtle p-2.5 font-mono text-[11px] text-muted-foreground">
                  {JSON.stringify(item.draftPayload, null, 2)}
                </pre>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Version Snapshots */}
      {(data?.versions.length ?? 0) > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="size-4 text-primary" aria-hidden="true" />
              <span>Published Version History</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border text-sm">
            {data!.versions.map((ver) => (
              <div
                key={ver.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div>
                  <span className="font-semibold">v{ver.versionNumber}</span>
                  <span className="ml-2 text-muted-foreground">{ver.changeSummary}</span>
                  <p className="text-xs text-muted-foreground">{formatDateTime(ver.createdAt)}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setRollbackTarget(ver)}>
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Rollback</span>
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Create/Edit Entry Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Portfolio Entry' : 'New Portfolio Entry'}</DialogTitle>
            <DialogDescription>
              Draft changes remain private until approved and published.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveItem} className="flex flex-col gap-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pf-section">Section</Label>
                <Select value={sectionKey} onValueChange={setSectionKey}>
                  <SelectTrigger id="pf-section">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PORTFOLIO_SECTIONS.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pf-item-key">Item Key</Label>
                <Input
                  id="pf-item-key"
                  value={itemKey}
                  onChange={(e) => setItemKey(e.target.value)}
                  placeholder="bhargav-workspace…"
                  required
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="pf-title">Display Title</Label>
                <Input
                  id="pf-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Bhargav Workspace…"
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pf-order">Sort Order</Label>
                <Input
                  id="pf-order"
                  type="number"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border bg-surface-subtle p-3">
              <div>
                <p className="text-sm font-medium">Approve for Public API</p>
                <p className="text-xs text-muted-foreground">
                  Only approved entries are projected into /api/public/v1/portfolio on publish.
                </p>
              </div>
              <Switch
                checked={approved}
                onCheckedChange={setApproved}
                aria-label="Approve item for public portfolio API"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pf-payload">Structured JSON Payload</Label>
              <Textarea
                id="pf-payload"
                value={payloadJsonText}
                onChange={(e) => setPayloadJsonText(e.target.value)}
                className="min-h-48 font-mono text-xs"
                spellCheck={false}
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Save Draft
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Publish Confirmation Dialog */}
      <Dialog open={publishConfirmOpen} onOpenChange={setPublishConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish Approved Portfolio Content?</DialogTitle>
            <DialogDescription>
              {approvedCount} approved entry(ies) will be published to /api/public/v1/portfolio
              using strict field allowlisting. Draft-only items stay private.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pf-publish-summary">Change Summary (optional)</Label>
            <Input
              id="pf-publish-summary"
              value={publishSummary}
              onChange={(e) => setPublishSummary(e.target.value)}
              placeholder="Added 2026 projects and updated bio…"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishConfirmOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void handlePublish()}>
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <span>{busy ? 'Publishing…' : 'Confirm Publish'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Public API Preview Modal */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Public API Response Preview (/api/public/v1/portfolio)</DialogTitle>
          </DialogHeader>
          <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-surface-subtle p-3 font-mono text-xs">
            {JSON.stringify(publicPreviewQuery.data ?? {}, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(rollbackTarget)}
        onOpenChange={(o) => !o && setRollbackTarget(null)}
        title={`Rollback portfolio to v${rollbackTarget?.versionNumber ?? ''}?`}
        description="Restores the selected historical snapshot as the active published portfolio state."
        confirmLabel="Confirm Rollback"
        busy={busy}
        onConfirm={handleRollback}
      />

      <ConfirmActionDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete portfolio entry?"
        description={`Delete "${deleteTarget?.title ?? ''}" from Portfolio CMS?`}
        confirmLabel="Delete Entry"
        destructive
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}
