'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Download,
  ExternalLink,
  Eye,
  Globe,
  LayoutGrid,
  List,
  Lock,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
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
import { CERTIFICATE_CATEGORIES } from '@/lib/constants';
import { formatDateOnly, isSafeHttpUrl } from '@/lib/utils';
import type { CertificateRecord, FileRecord } from '@/types/workspace';

export function CertificateVault() {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [viewMode, setViewMode] = React.useState<'cards' | 'list'>('cards');
  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState('ALL');
  const [favoritesOnly, setFavoritesOnly] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CertificateRecord | null>(null);
  const [publishConfirm, setPublishConfirm] = React.useState<CertificateRecord | null>(null);
  const [deleteConfirm, setDeleteConfirm] = React.useState<CertificateRecord | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Form fields
  const [title, setTitle] = React.useState('');
  const [category, setCategory] = React.useState<string>(CERTIFICATE_CATEGORIES[4]);
  const [issuingOrganization, setIssuingOrganization] = React.useState('');
  const [issueDate, setIssueDate] = React.useState('');
  const [expirationDate, setExpirationDate] = React.useState('');
  const [credentialId, setCredentialId] = React.useState('');
  const [credentialUrl, setCredentialUrl] = React.useState('');
  const [fileId, setFileId] = React.useState<string>('NONE');
  const [description, setDescription] = React.useState('');
  const [tagsText, setTagsText] = React.useState('');

  const { data: certsData, isLoading } = useQuery<{ items: CertificateRecord[] }>({
    queryKey: ['certificates', categoryFilter, search, favoritesOnly],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      if (search.trim()) params.set('q', search.trim());
      if (favoritesOnly) params.set('favorites', 'true');
      const res = await fetch(`/api/certificates?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to load certificates');
      return res.json();
    },
  });

  const { data: driveFilesData } = useQuery<{ files: FileRecord[] }>({
    queryKey: ['drive-files-for-certs'],
    queryFn: async () => {
      const res = await fetch('/api/drive/items?view=recent&limit=100');
      if (!res.ok) return { files: [] };
      return res.json();
    },
  });

  const openCreateForm = () => {
    setEditing(null);
    setTitle('');
    setCategory(CERTIFICATE_CATEGORIES[4]);
    setIssuingOrganization('');
    setIssueDate('');
    setExpirationDate('');
    setCredentialId('');
    setCredentialUrl('');
    setFileId('NONE');
    setDescription('');
    setTagsText('');
    setFormOpen(true);
  };

  const openEditForm = (cert: CertificateRecord) => {
    setEditing(cert);
    setTitle(cert.title);
    setCategory(cert.category);
    setIssuingOrganization(cert.issuingOrganization);
    setIssueDate(cert.issueDate);
    setExpirationDate(cert.expirationDate ?? '');
    setCredentialId(cert.credentialId ?? '');
    setCredentialUrl(cert.credentialUrl ?? '');
    setFileId(cert.fileId ?? 'NONE');
    setDescription(cert.description ?? '');
    setTagsText(cert.tags.join(', '));
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        title,
        category,
        issuingOrganization,
        issueDate,
        expirationDate: expirationDate || null,
        credentialId: credentialId || null,
        credentialUrl: credentialUrl || null,
        fileId: fileId === 'NONE' ? null : fileId,
        description: description || null,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      };

      const res = await fetch(editing ? `/api/certificates/${editing.id}` : '/api/certificates', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Save failed');

      setFormOpen(false);
      notify({
        title: editing ? 'Certificate updated' : 'Certificate saved privately',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['certificates'] });
    } catch (err) {
      notify({
        title: 'Could not save certificate',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFavorite = async (cert: CertificateRecord) => {
    await fetch(`/api/certificates/${cert.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isFavorite: !cert.isFavorite }),
    });
    void queryClient.invalidateQueries({ queryKey: ['certificates'] });
  };

  const handleConfirmPublish = async () => {
    if (!publishConfirm) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/certificates/${publishConfirm.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublished: !publishConfirm.isPublished }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Update failed');
      notify({
        title: publishConfirm.isPublished
          ? 'Certificate set to private'
          : 'Certificate marked published',
        variant: 'success',
      });
      setPublishConfirm(null);
      void queryClient.invalidateQueries({ queryKey: ['certificates'] });
    } catch (err) {
      notify({
        title: 'Publication update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/certificates/${deleteConfirm.id}`, { method: 'DELETE' });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Delete failed');
      notify({ title: 'Certificate removed', variant: 'success' });
      setDeleteConfirm(null);
      void queryClient.invalidateQueries({ queryKey: ['certificates'] });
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

  const openFileAccess = async (targetFileId: string, mode: 'preview' | 'download') => {
    const res = await fetch(`/api/drive/files/${targetFileId}/access?mode=${mode}`);
    const body = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !body.url) {
      notify({
        title: 'File access unavailable',
        description: body.error?.message || 'Configure R2 credentials to access stored files.',
        variant: 'error',
      });
      return;
    }
    window.open(body.url, '_blank', 'noopener,noreferrer');
  };

  const items = certsData?.items ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Certificate Vault
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Private vault for academic marksheets, B.Tech records, technical certifications, and
            internship credentials.
          </p>
        </div>
        <Button onClick={openCreateForm}>
          <Plus className="size-4" aria-hidden="true" />
          <span>Add Certificate</span>
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search certificate title, issuer, or credential ID…"
            aria-label="Search certificates"
            className="pl-9"
          />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Filter by certificate category">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Categories</SelectItem>
            {CERTIFICATE_CATEGORIES.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1.5">
          <Button
            variant={favoritesOnly ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setFavoritesOnly((v) => !v)}
          >
            <Star className="size-3.5" aria-hidden="true" />
            <span>Favorites</span>
          </Button>
          <Button
            variant={viewMode === 'cards' ? 'secondary' : 'ghost'}
            size="icon"
            onClick={() => setViewMode('cards')}
            aria-label="Card view"
          >
            <LayoutGrid className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant={viewMode === 'list' ? 'secondary' : 'ghost'}
            size="icon"
            onClick={() => setViewMode('list')}
            aria-label="List view"
          >
            <List className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface px-6 py-14 text-center">
          <Award className="size-10 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold">No certificates recorded yet</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Store your academic records, technical certifications, and internship letters with
            private-by-default visibility.
          </p>
          <Button className="mt-4" onClick={openCreateForm}>
            Add First Certificate
          </Button>
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((cert) => (
            <article
              key={cert.id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <Badge variant="secondary">{cert.category}</Badge>
                  <div className="flex items-center gap-1">
                    <Badge variant={cert.isPublished ? 'success' : 'outline'}>
                      {cert.isPublished ? (
                        <>
                          <Globe className="size-3" aria-hidden="true" />
                          <span>Published</span>
                        </>
                      ) : (
                        <>
                          <Lock className="size-3" aria-hidden="true" />
                          <span>Private</span>
                        </>
                      )}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(cert)}
                      aria-label={cert.isFavorite ? 'Remove favorite' : 'Favorite certificate'}
                      className="rounded p-1 text-muted-foreground hover:text-warning"
                    >
                      <Star
                        className={`size-4 ${cert.isFavorite ? 'fill-warning text-warning' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                <h2 className="text-base font-semibold text-foreground">{cert.title}</h2>
                <p className="text-sm text-muted-foreground">{cert.issuingOrganization}</p>

                <dl className="mt-1 grid grid-cols-2 gap-2 text-xs text-muted-foreground tabular-nums">
                  <div>
                    <dt>Issued</dt>
                    <dd className="font-medium text-foreground">{formatDateOnly(cert.issueDate)}</dd>
                  </div>
                  {cert.expirationDate ? (
                    <div>
                      <dt>Expires</dt>
                      <dd className="font-medium text-foreground">
                        {formatDateOnly(cert.expirationDate)}
                      </dd>
                    </div>
                  ) : null}
                  {cert.credentialId ? (
                    <div className="col-span-2">
                      <dt>Credential ID</dt>
                      <dd className="truncate font-mono text-foreground">{cert.credentialId}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <div className="flex items-center gap-1">
                  {cert.fileId ? (
                    <>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Preview ${cert.title}`}
                        onClick={() => void openFileAccess(cert.fileId!, 'preview')}
                      >
                        <Eye className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Download ${cert.title}`}
                        onClick={() => void openFileAccess(cert.fileId!, 'download')}
                      >
                        <Download className="size-4" aria-hidden="true" />
                      </Button>
                    </>
                  ) : null}
                  {cert.credentialUrl && isSafeHttpUrl(cert.credentialUrl) ? (
                    <Button size="icon-sm" variant="ghost" asChild>
                      <a
                        href={cert.credentialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Verify ${cert.title} externally`}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                      </a>
                    </Button>
                  ) : null}
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPublishConfirm(cert)}
                  >
                    {cert.isPublished ? 'Unpublish' : 'Publish'}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Edit ${cert.title}`}
                    onClick={() => openEditForm(cert)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Delete ${cert.title}`}
                    onClick={() => setDeleteConfirm(cert)}
                  >
                    <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-muted-foreground">
                <th className="px-4 py-2.5">Title</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Issuer</th>
                <th className="px-4 py-2.5">Issued</th>
                <th className="px-4 py-2.5">State</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((cert) => (
                <tr key={cert.id} className="hover:bg-surface-subtle/40">
                  <td className="px-4 py-3 font-medium text-foreground">{cert.title}</td>
                  <td className="px-4 py-3 text-muted-foreground">{cert.category}</td>
                  <td className="px-4 py-3 text-muted-foreground">{cert.issuingOrganization}</td>
                  <td className="px-4 py-3 text-muted-foreground tabular-nums">
                    {formatDateOnly(cert.issueDate)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={cert.isPublished ? 'success' : 'outline'}>
                      {cert.isPublished ? 'Published' : 'Private'}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button size="sm" variant="outline" onClick={() => setPublishConfirm(cert)}>
                        {cert.isPublished ? 'Unpublish' : 'Publish'}
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Edit ${cert.title}`}
                        onClick={() => openEditForm(cert)}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Delete ${cert.title}`}
                        onClick={() => setDeleteConfirm(cert)}
                      >
                        <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Certificate' : 'Add Certificate'}</DialogTitle>
            <DialogDescription>
              All records start strictly private. Sensitive academic marksheets are never
              auto-published.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cert-title">Certificate Title</Label>
              <Input
                id="cert-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="AWS Certified Developer - Associate…"
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cert-category">Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger id="cert-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CERTIFICATE_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cert-issuer">Issuing Organization</Label>
                <Input
                  id="cert-issuer"
                  value={issuingOrganization}
                  onChange={(e) => setIssuingOrganization(e.target.value)}
                  placeholder="Amazon Web Services…"
                  required
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cert-issue-date">Issue Date</Label>
                <Input
                  id="cert-issue-date"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cert-exp-date">Expiration Date (optional)</Label>
                <Input
                  id="cert-exp-date"
                  type="date"
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cert-cred-id">Credential ID</Label>
                <Input
                  id="cert-cred-id"
                  value={credentialId}
                  onChange={(e) => setCredentialId(e.target.value)}
                  placeholder="CERT-2026-001…"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cert-cred-url">Verification URL</Label>
                <Input
                  id="cert-cred-url"
                  type="url"
                  value={credentialUrl}
                  onChange={(e) => setCredentialUrl(e.target.value)}
                  placeholder="https://verify.example.com/…"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cert-file">Associated Drive File (optional)</Label>
              <Select value={fileId} onValueChange={setFileId}>
                <SelectTrigger id="cert-file">
                  <SelectValue placeholder="Link an uploaded Drive file" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">No linked file</SelectItem>
                  {(driveFilesData?.files ?? []).map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cert-tags">Tags (comma-separated)</Label>
              <Input
                id="cert-tags"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="cloud, btech, verified…"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cert-desc">Description</Label>
              <Textarea
                id="cert-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notes or coursework summary…"
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save Certificate'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(publishConfirm)}
        onOpenChange={(o) => !o && setPublishConfirm(null)}
        title={
          publishConfirm?.isPublished
            ? 'Set certificate to private?'
            : 'Approve certificate for publication?'
        }
        description={
          publishConfirm?.isPublished
            ? `"${publishConfirm.title}" will no longer be eligible for public portfolio exposure.`
            : `Confirm you intentionally want to mark "${publishConfirm?.title ?? ''}" (${publishConfirm?.category ?? ''}) as published. Never publish sensitive academic records unless intended.`
        }
        confirmLabel={publishConfirm?.isPublished ? 'Make Private' : 'Confirm Publish'}
        busy={busy}
        onConfirm={handleConfirmPublish}
      />

      <ConfirmActionDialog
        open={Boolean(deleteConfirm)}
        onOpenChange={(o) => !o && setDeleteConfirm(null)}
        title="Remove certificate record?"
        description={`Remove "${deleteConfirm?.title ?? ''}" from your Certificate Vault. Linked Drive files remain safe in Cloud Drive.`}
        confirmLabel="Remove Certificate"
        destructive
        busy={busy}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
