'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  History,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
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
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-provider';
import { RESUME_VARIANTS } from '@/lib/constants';
import { formatBytes, formatDateTime } from '@/lib/utils';
import type { FileRecord, ResumeRecord, ResumeVersionRecord } from '@/types/workspace';

export function ResumeManager() {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newTitle, setNewTitle] = React.useState('');
  const [newVariant, setNewVariant] = React.useState<string>(RESUME_VARIANTS[0]);
  const [newRole, setNewRole] = React.useState('');
  const [newDesc, setNewDesc] = React.useState('');

  const [addVersionResume, setAddVersionResume] = React.useState<ResumeRecord | null>(null);
  const [versionLabel, setVersionLabel] = React.useState('v1.0');
  const [versionNotes, setVersionNotes] = React.useState('');
  const [selectedPdfFileId, setSelectedPdfFileId] = React.useState('');

  const [compareResume, setCompareResume] = React.useState<ResumeRecord | null>(null);
  const [publishTarget, setPublishTarget] = React.useState<{
    resume: ResumeRecord;
    version: ResumeVersionRecord;
  } | null>(null);
  const [unpublishOpen, setUnpublishOpen] = React.useState(false);
  const [deleteVerTarget, setDeleteVerTarget] = React.useState<{
    resumeId: string;
    version: ResumeVersionRecord;
  } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const { data: resumesData, isLoading } = useQuery<{ items: ResumeRecord[] }>({
    queryKey: ['resumes'],
    queryFn: async () => {
      const res = await fetch('/api/resumes');
      if (!res.ok) throw new Error('Failed to load resumes');
      return res.json();
    },
  });

  const { data: pdfFilesData } = useQuery<{ files: FileRecord[] }>({
    queryKey: ['drive-pdf-files'],
    queryFn: async () => {
      const res = await fetch('/api/drive/items?extension=pdf&limit=100');
      if (!res.ok) return { files: [] };
      return res.json();
    },
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['resumes'] });

  const handleCreateResume = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/resumes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle,
          variant: newVariant,
          targetRole: newRole || null,
          description: newDesc || null,
        }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Could not create resume');
      setCreateOpen(false);
      setNewTitle('');
      setNewRole('');
      setNewDesc('');
      notify({ title: 'Resume variant created', variant: 'success' });
      refresh();
    } catch (err) {
      notify({
        title: 'Failed to create resume',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAttachVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addVersionResume || !selectedPdfFileId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/resumes/${addVersionResume.id}/versions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: selectedPdfFileId,
          versionLabel,
          notes: versionNotes || null,
        }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Failed to add version');
      setAddVersionResume(null);
      setVersionLabel('v1.0');
      setVersionNotes('');
      setSelectedPdfFileId('');
      notify({ title: 'Resume version attached', variant: 'success' });
      refresh();
    } catch (err) {
      notify({
        title: 'Could not attach version',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSetCurrent = async (resumeId: string, versionId: string) => {
    const res = await fetch(`/api/resumes/${resumeId}/versions`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId }),
    });
    if (res.ok) {
      notify({ title: 'Restored as current version', variant: 'success' });
      refresh();
    }
  };

  const handlePublish = async () => {
    if (!publishTarget) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/resumes/${publishTarget.resume.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId: publishTarget.version.id }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Publish failed');
      setPublishTarget(null);
      notify({
        title: 'Resume published',
        description: 'Live immediately at /api/public/resume without redeploying.',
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

  const handleUnpublish = async () => {
    setBusy(true);
    try {
      const active = resumesData?.items.find((r) => r.publishedVersionId);
      const id = active?.id ?? 'current';
      const res = await fetch(`/api/resumes/${id}/publish`, { method: 'DELETE' });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Unpublish failed');
      setUnpublishOpen(false);
      notify({ title: 'Public resume unpublished', variant: 'success' });
      refresh();
    } catch (err) {
      notify({
        title: 'Unpublish failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteVersion = async () => {
    if (!deleteVerTarget) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/resumes/${deleteVerTarget.resumeId}/versions?versionId=${encodeURIComponent(
          deleteVerTarget.version.id,
        )}`,
        { method: 'DELETE' },
      );
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Delete failed');
      setDeleteVerTarget(null);
      notify({ title: 'Resume version deleted', variant: 'success' });
      refresh();
    } catch (err) {
      notify({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const openFileAccess = async (fileId: string, mode: 'preview' | 'download') => {
    const res = await fetch(`/api/drive/files/${fileId}/access?mode=${mode}`);
    const body = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !body.url) {
      notify({
        title: 'Access unavailable',
        description: body.error?.message || 'Configure private R2 credentials first.',
        variant: 'error',
      });
      return;
    }
    window.open(body.url, '_blank', 'noopener,noreferrer');
  };

  const items = resumesData?.items ?? [];
  const publishedResume = items.find((r) => r.publishedVersionId);
  const publishedVersion = publishedResume?.versions?.find(
    (v) => v.id === publishedResume.publishedVersionId,
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Resume Manager</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Manage role-tailored resume variants, version history, and your stable public resume
            endpoint.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          <span>New Resume Variant</span>
        </Button>
      </div>

      {/* Public Resume Endpoint Status */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Globe className="size-4 text-secondary" aria-hidden="true" />
              <span>Stable Publication Endpoint</span>
            </CardTitle>
            <CardDescription className="mt-1">
              Point your portfolio or applications to{' '}
              <code className="font-mono text-foreground">/api/public/resume</code>. Swapping the
              published version updates delivery immediately without redeploying.
            </CardDescription>
          </div>
          {publishedResume && publishedVersion ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">
                Live: {publishedResume.title} ({publishedVersion.versionLabel})
              </Badge>
              <Button size="sm" variant="outline" asChild>
                <a href="/api/public/resume" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  <span>Test Public URL</span>
                </a>
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setUnpublishOpen(true)}>
                Unpublish
              </Button>
            </div>
          ) : (
            <Badge variant="outline">Not Published (404 on /api/public/resume)</Badge>
          )}
        </CardHeader>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface px-6 py-14 text-center">
          <FileText className="size-10 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold">No resume variants created yet</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Upload PDF resumes in Cloud Drive, then create variants like General Software Engineer,
            Full Stack Developer, or Java Developer here.
          </p>
          <Button className="mt-4" onClick={() => setCreateOpen(true)}>
            Create First Resume Variant
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((resume) => {
            const versions = resume.versions ?? [];
            return (
              <Card key={resume.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Badge variant="secondary">{resume.variant}</Badge>
                      <CardTitle className="mt-2">{resume.title}</CardTitle>
                      {resume.targetRole ? (
                        <CardDescription className="mt-0.5">{resume.targetRole}</CardDescription>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {versions.length >= 2 ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setCompareResume(resume)}
                        >
                          <History className="size-3.5" aria-hidden="true" />
                          <span>Compare</span>
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAddVersionResume(resume);
                          setVersionLabel(`v${versions.length + 1}.0`);
                        }}
                      >
                        <Upload className="size-3.5" aria-hidden="true" />
                        <span>Add Version</span>
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {versions.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      No PDF versions attached yet. Upload a PDF in Cloud Drive and attach it here.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {versions.map((ver) => {
                        const isCurrent = resume.currentVersionId === ver.id;
                        const isPublished = resume.publishedVersionId === ver.id;
                        return (
                          <li
                            key={ver.id}
                            className="flex flex-col gap-2 rounded-lg border border-border bg-surface-subtle/50 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-foreground">
                                  {ver.versionLabel}
                                </span>
                                {isCurrent ? <Badge variant="default">Current</Badge> : null}
                                {isPublished ? <Badge variant="success">Published</Badge> : null}
                              </div>
                              <p className="mt-1 truncate text-muted-foreground">
                                {ver.fileName ?? 'PDF'} ·{' '}
                                {ver.fileSizeBytes ? formatBytes(ver.fileSizeBytes) : '—'} ·{' '}
                                {formatDateTime(ver.createdAt)}
                              </p>
                              {ver.notes ? (
                                <p className="mt-0.5 text-muted-foreground">{ver.notes}</p>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1">
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Preview ${ver.versionLabel}`}
                                onClick={() => void openFileAccess(ver.fileId, 'preview')}
                              >
                                <Eye className="size-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Download ${ver.versionLabel}`}
                                onClick={() => void openFileAccess(ver.fileId, 'download')}
                              >
                                <Download className="size-3.5" aria-hidden="true" />
                              </Button>
                              {!isCurrent ? (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label={`Restore ${ver.versionLabel} as current`}
                                  onClick={() => void handleSetCurrent(resume.id, ver.id)}
                                >
                                  <RotateCcw className="size-3.5" aria-hidden="true" />
                                </Button>
                              ) : null}
                              {!isPublished ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setPublishTarget({ resume, version: ver })}
                                >
                                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                                  <span>Publish</span>
                                </Button>
                              ) : null}
                              {!isPublished ? (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label={`Delete ${ver.versionLabel}`}
                                  onClick={() =>
                                    setDeleteVerTarget({ resumeId: resume.id, version: ver })
                                  }
                                >
                                  <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                                </Button>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Resume Variant Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Resume Variant</DialogTitle>
            <DialogDescription>
              Keep role-specific resumes organized with independent version histories.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateResume} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-title">Resume Title</Label>
              <Input
                id="res-title"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Katakam Bhargav — Full Stack 2026…"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-variant">Variant Category</Label>
              <Select value={newVariant} onValueChange={setNewVariant}>
                <SelectTrigger id="res-variant">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RESUME_VARIANTS.map((v) => (
                    <SelectItem key={v} value={v}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-role">Target Role (optional)</Label>
              <Input
                id="res-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                placeholder="Software Development Engineer…"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-desc">Notes</Label>
              <Textarea
                id="res-desc"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Focus areas, keywords, or applications…"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Creating…' : 'Create Variant'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Attach Version Dialog */}
      <Dialog
        open={Boolean(addVersionResume)}
        onOpenChange={(o) => !o && setAddVersionResume(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Attach PDF Version</DialogTitle>
            <DialogDescription>
              Select an uploaded PDF from Cloud Drive for &ldquo;{addVersionResume?.title}&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAttachVersion} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ver-file">PDF File from Cloud Drive</Label>
              <Select value={selectedPdfFileId} onValueChange={setSelectedPdfFileId}>
                <SelectTrigger id="ver-file">
                  <SelectValue placeholder="Choose a PDF file…" />
                </SelectTrigger>
                <SelectContent>
                  {(pdfFilesData?.files ?? []).map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name} ({formatBytes(f.sizeBytes)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ver-label">Version Label</Label>
              <Input
                id="ver-label"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="v2.1-spring-2026…"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ver-notes">Version Notes</Label>
              <Textarea
                id="ver-notes"
                value={versionNotes}
                onChange={(e) => setVersionNotes(e.target.value)}
                placeholder="Updated project metrics and internship summary…"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddVersionResume(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !selectedPdfFileId}>
                {busy ? 'Attaching…' : 'Attach Version'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Compare Version Metadata Dialog */}
      <Dialog open={Boolean(compareResume)} onOpenChange={(o) => !o && setCompareResume(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Compare Versions: {compareResume?.title}</DialogTitle>
            <DialogDescription>
              Side-by-side version metadata comparison. All historical versions remain private.
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-subtle text-muted-foreground">
                  <th className="px-3 py-2">Version</th>
                  <th className="px-3 py-2">File</th>
                  <th className="px-3 py-2">Size</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(compareResume?.versions ?? []).map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2 font-medium">{v.versionLabel}</td>
                    <td className="px-3 py-2">{v.fileName ?? 'PDF'}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {v.fileSizeBytes ? formatBytes(v.fileSizeBytes) : '—'}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{formatDateTime(v.createdAt)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{v.notes ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(publishTarget)}
        onOpenChange={(o) => !o && setPublishTarget(null)}
        title="Publish selected resume version?"
        description={`Publishing "${publishTarget?.resume.title ?? ''}" (${publishTarget?.version.versionLabel ?? ''}) copies this PDF to the publication bucket and serves it via /api/public/resume. Previous versions remain private.`}
        confirmLabel="Publish Resume"
        busy={busy}
        onConfirm={handlePublish}
      />

      <ConfirmActionDialog
        open={unpublishOpen}
        onOpenChange={setUnpublishOpen}
        title="Revoke public resume access?"
        description="Unpublishing removes the public copy and immediately makes /api/public/resume return 404 for new requests. Already-issued signed URLs expire within 3 minutes."
        confirmLabel="Unpublish Resume"
        destructive
        busy={busy}
        onConfirm={handleUnpublish}
      />

      <ConfirmActionDialog
        open={Boolean(deleteVerTarget)}
        onOpenChange={(o) => !o && setDeleteVerTarget(null)}
        title="Delete resume version?"
        description={`Remove version "${deleteVerTarget?.version.versionLabel ?? ''}" from this resume? The underlying Drive file remains in Cloud Drive.`}
        confirmLabel="Delete Version"
        destructive
        busy={busy}
        onConfirm={handleDeleteVersion}
      />
    </div>
  );
}
