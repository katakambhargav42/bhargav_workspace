'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  List,
  MoreVertical,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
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
import { DEFAULT_DRIVE_CATEGORIES, PREVIEWABLE_EXTENSIONS } from '@/lib/constants';
import { formatBytes, formatDateTime, formatRelativeTime } from '@/lib/utils';
import type {
  AuditLogRecord,
  FileRecord,
  FileVersionRecord,
  FolderRecord,
  StorageBreakdown,
} from '@/types/workspace';

interface DriveBrowserProps {
  view?: 'all' | 'documents' | 'favorites' | 'recent' | 'trash';
  folderId?: string | null;
  title: string;
  subtitle: string;
  r2Configured: boolean;
}

interface UploadTask {
  localId: string;
  file: File;
  progress: number;
  status: 'queued' | 'uploading' | 'verifying' | 'done' | 'error' | 'cancelled';
  error?: string;
  abortController?: AbortController;
  xhr?: XMLHttpRequest;
  sessionId?: string;
}

interface DriveListResponse {
  folders: FolderRecord[];
  files: FileRecord[];
  breadcrumbs: Array<{ id: string; name: string }>;
  totalFiles: number;
  storage: StorageBreakdown;
}

function getFileIcon(ext: string) {
  const lower = ext.toLowerCase();
  if (['png', 'jpg', 'jpeg', 'webp'].includes(lower)) return ImageIcon;
  if (['xlsx', 'csv'].includes(lower)) return FileSpreadsheet;
  if (lower === 'zip') return FileArchive;
  if (['pdf', 'docx', 'pptx', 'txt'].includes(lower)) return FileText;
  return FileIcon;
}

export function DriveBrowser({
  view = 'all',
  folderId = null,
  title,
  subtitle,
  r2Configured,
}: DriveBrowserProps) {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [viewMode, setViewMode] = React.useState<'grid' | 'list'>(
    (searchParams.get('layout') as 'grid' | 'list') || 'list',
  );
  const [search, setSearch] = React.useState(searchParams.get('q') ?? '');
  const [debouncedSearch, setDebouncedSearch] = React.useState(search);
  const [categoryFilter, setCategoryFilter] = React.useState(
    searchParams.get('category') ?? 'ALL',
  );
  const [extFilter, setExtFilter] = React.useState(searchParams.get('ext') ?? 'ALL');
  const [sortBy, setSortBy] = React.useState<'name' | 'size' | 'type' | 'updated'>(
    (searchParams.get('sortBy') as 'name' | 'size' | 'type' | 'updated') || 'updated',
  );
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>(
    (searchParams.get('sortDir') as 'asc' | 'desc') || 'desc',
  );

  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [dragActive, setDragActive] = React.useState(false);
  const [uploads, setUploads] = React.useState<UploadTask[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const replaceInputRef = React.useRef<HTMLInputElement | null>(null);
  const [replaceTargetFile, setReplaceTargetFile] = React.useState<FileRecord | null>(null);

  // Dialog states
  const [newFolderOpen, setNewFolderOpen] = React.useState(false);
  const [newFolderName, setNewFolderName] = React.useState('');
  const [newFolderCategory, setNewFolderCategory] = React.useState<string>('Other');
  const [creatingFolder, setCreatingFolder] = React.useState(false);

  const [detailFileId, setDetailFileId] = React.useState<string | null>(null);
  const [previewState, setPreviewState] = React.useState<{
    file: FileRecord;
    url: string;
    textContent?: string;
  } | null>(null);

  const [renameTarget, setRenameTarget] = React.useState<FileRecord | null>(null);
  const [renameValue, setRenameValue] = React.useState('');
  const [moveTarget, setMoveTarget] = React.useState<FileRecord | null>(null);
  const [moveDestFolderId, setMoveDestFolderId] = React.useState<string>('ROOT');

  const [permanentDeleteTarget, setPermanentDeleteTarget] = React.useState<FileRecord | null>(null);
  const [deletingPermanent, setDeletingPermanent] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);

  const queryKey = [
    'drive-items',
    view,
    folderId,
    debouncedSearch,
    categoryFilter,
    extFilter,
    sortBy,
    sortDir,
  ];

  const { data, isLoading, isError, error, refetch } = useQuery<DriveListResponse>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('view', view);
      if (folderId) params.set('folderId', folderId);
      if (debouncedSearch) params.set('q', debouncedSearch);
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      if (extFilter !== 'ALL') params.set('extension', extFilter);
      params.set('sortBy', sortBy);
      params.set('sortDir', sortDir);
      const res = await fetch(`/api/drive/items?${params.toString()}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(body.error?.message || 'Failed to load drive items');
      }
      return (await res.json()) as DriveListResponse;
    },
  });

  const detailQuery = useQuery<{
    file: FileRecord;
    versions: FileVersionRecord[];
    activity: AuditLogRecord[];
  }>({
    queryKey: ['drive-file-detail', detailFileId],
    enabled: Boolean(detailFileId),
    queryFn: async () => {
      const res = await fetch(`/api/drive/files/${detailFileId}`);
      if (!res.ok) throw new Error('Failed to load file details');
      return res.json();
    },
  });

  const refreshDrive = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['drive-items'] });
    if (detailFileId) {
      void queryClient.invalidateQueries({ queryKey: ['drive-file-detail', detailFileId] });
    }
  }, [detailFileId, queryClient]);

  const startFileUpload = React.useCallback(
    async (file: File, replaceFileId?: string | null) => {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const task: UploadTask = {
        localId,
        file,
        progress: 0,
        status: 'queued',
      };
      setUploads((prev) => [task, ...prev.slice(0, 7)]);

      const updateTask = (patch: Partial<UploadTask>) => {
        setUploads((prev) => prev.map((t) => (t.localId === localId ? { ...t, ...patch } : t)));
      };

      try {
        const initRes = await fetch('/api/drive/uploads/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            folderId,
            category: categoryFilter !== 'ALL' ? categoryFilter : 'Other',
            replaceFileId: replaceFileId ?? null,
            idempotencyKey: `${localId}-${file.name}-${file.size}`,
          }),
        });

        const initBody = (await initRes.json()) as {
          uploadSessionId?: string;
          uploadUrl?: string;
          requiredHeaders?: Record<string, string>;
          error?: { message?: string };
        };

        if (!initRes.ok || !initBody.uploadUrl || !initBody.uploadSessionId) {
          throw new Error(initBody.error?.message || 'Failed to initiate upload');
        }

        const sessionId = initBody.uploadSessionId;
        updateTask({ status: 'uploading', sessionId });

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          updateTask({ xhr });
          xhr.open('PUT', initBody.uploadUrl!);
          for (const [k, v] of Object.entries(initBody.requiredHeaders ?? {})) {
            xhr.setRequestHeader(k, v);
          }

          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              updateTask({ progress: Math.round((ev.loaded / ev.total) * 100) });
            }
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              reject(new Error(`Storage upload returned HTTP ${xhr.status}`));
            }
          };
          xhr.onerror = () => reject(new Error('Network error uploading directly to R2'));
          xhr.onabort = () => reject(new Error('CANCELLED'));
          xhr.send(file);
        });

        updateTask({ status: 'verifying', progress: 100 });
        const finRes = await fetch(`/api/drive/uploads/${sessionId}/finalize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const finBody = (await finRes.json()) as { error?: { message?: string } };
        if (!finRes.ok) {
          throw new Error(finBody.error?.message || 'Upload verification failed');
        }

        updateTask({ status: 'done', progress: 100 });
        notify({
          title: replaceFileId ? 'New version uploaded' : 'File uploaded',
          description: `${file.name} verified and stored safely.`,
          variant: 'success',
        });
        refreshDrive();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed';
        if (message === 'CANCELLED') {
          updateTask({ status: 'cancelled' });
          return;
        }
        updateTask({ status: 'error', error: message });
        notify({ title: `Upload failed: ${file.name}`, description: message, variant: 'error' });
      }
    },
    [categoryFilter, folderId, notify, refreshDrive],
  );

  const handleFilesSelected = (fileList: FileList | null, replaceFileId?: string | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    // Bound concurrent browser-to-R2 uploads to keep mobile/network responsive
    files.slice(0, 5).forEach((file) => {
      void startFileUpload(file, replaceFileId);
    });
    if (files.length > 5) {
      notify({
        title: 'Batch capped at 5 files',
        description: 'First 5 files started. Upload remaining files once these complete.',
        variant: 'warning',
      });
    }
  };

  const cancelUpload = async (task: UploadTask) => {
    task.xhr?.abort();
    if (task.sessionId) {
      await fetch(`/api/drive/uploads/${task.sessionId}/finalize`, { method: 'DELETE' }).catch(
        () => undefined,
      );
    }
    setUploads((prev) =>
      prev.map((t) => (t.localId === task.localId ? { ...t, status: 'cancelled' } : t)),
    );
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      const res = await fetch('/api/drive/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newFolderName.trim(),
          parentId: folderId,
          category: newFolderCategory,
        }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Failed to create folder');
      setNewFolderName('');
      setNewFolderOpen(false);
      notify({ title: 'Folder created', variant: 'success' });
      refreshDrive();
    } catch (err) {
      notify({
        title: 'Could not create folder',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleOpenAccess = async (file: FileRecord, mode: 'preview' | 'download', versionId?: string) => {
    try {
      const params = new URLSearchParams({ mode });
      if (versionId) params.set('versionId', versionId);
      const res = await fetch(`/api/drive/files/${file.id}/access?${params.toString()}`);
      const body = (await res.json()) as { url?: string; error?: { message?: string } };
      if (!res.ok || !body.url) {
        throw new Error(body.error?.message || 'Could not issue signed URL');
      }

      if (mode === 'download') {
        const a = document.createElement('a');
        a.href = body.url;
        a.download = file.name;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }

      if (['txt', 'csv'].includes(file.extension.toLowerCase())) {
        const textRes = await fetch(body.url);
        const text = await textRes.text();
        setPreviewState({ file, url: body.url, textContent: text.slice(0, 100_000) });
      } else {
        setPreviewState({ file, url: body.url });
      }
    } catch (err) {
      notify({
        title: mode === 'preview' ? 'Preview unavailable' : 'Download failed',
        description: err instanceof Error ? err.message : 'Unable to access file',
        variant: 'error',
      });
    }
  };

  const toggleFavorite = async (file: FileRecord) => {
    const res = await fetch(`/api/drive/files/${file.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isFavorite: !file.isFavorite }),
    });
    if (res.ok) refreshDrive();
  };

  const handleTrashFile = async (file: FileRecord) => {
    const res = await fetch(`/api/drive/files/${file.id}`, { method: 'DELETE' });
    if (res.ok) {
      notify({ title: 'Moved to Trash', description: file.name });
      refreshDrive();
    }
  };

  const handleRestoreFile = async (file: FileRecord) => {
    const res = await fetch(`/api/drive/files/${file.id}/restore`, { method: 'POST' });
    if (res.ok) {
      notify({ title: 'File restored', description: file.name, variant: 'success' });
      refreshDrive();
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteTarget) return;
    setDeletingPermanent(true);
    try {
      const res = await fetch(`/api/drive/files/${permanentDeleteTarget.id}?permanent=true`, {
        method: 'DELETE',
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || 'Delete failed');
      notify({ title: 'File permanently deleted', variant: 'success' });
      setPermanentDeleteTarget(null);
      if (detailFileId === permanentDeleteTarget.id) setDetailFileId(null);
      refreshDrive();
    } catch (err) {
      notify({
        title: 'Permanent delete failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setDeletingPermanent(false);
    }
  };

  const handleBulkTrash = async () => {
    const ids = Array.from(selectedIds);
    await Promise.all(
      ids.map((id) => fetch(`/api/drive/files/${id}`, { method: 'DELETE' })),
    );
    setSelectedIds(new Set());
    notify({ title: `Moved ${ids.length} item(s) to Trash` });
    refreshDrive();
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    const res = await fetch(`/api/drive/files/${renameTarget.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: renameValue.trim() }),
    });
    if (res.ok) {
      setRenameTarget(null);
      notify({ title: 'File renamed', variant: 'success' });
      refreshDrive();
    }
  };

  const handleMoveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    const res = await fetch(`/api/drive/files/${moveTarget.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId: moveDestFolderId === 'ROOT' ? null : moveDestFolderId }),
    });
    if (res.ok) {
      setMoveTarget(null);
      notify({ title: 'File moved', variant: 'success' });
      refreshDrive();
    }
  };

  const handleCopyFile = async (file: FileRecord) => {
    const res = await fetch(`/api/drive/files/${file.id}/copy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (res.ok) {
      notify({ title: 'File copied', description: `${file.name} duplicated.`, variant: 'success' });
      refreshDrive();
    }
  };

  const handleSaveDetails = async (payload: {
    category: string;
    description: string;
    tags: string[];
  }) => {
    if (!detailFileId) return;
    const res = await fetch(`/api/drive/files/${detailFileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      notify({ title: 'File details updated', variant: 'success' });
      refreshDrive();
    }
  };

  const storage = data?.storage;

  return (
    <div
      className="flex flex-col gap-5"
      onDragOver={(e) => {
        if (view !== 'trash') {
          e.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (view !== 'trash') {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {view !== 'trash' ? (
            <>
              <Button variant="outline" onClick={() => setNewFolderOpen(true)}>
                <FolderPlus className="size-4" aria-hidden="true" />
                <span>New Folder</span>
              </Button>
              <Button
                onClick={() => fileInputRef.current?.click()}
                disabled={!r2Configured}
                title={!r2Configured ? 'Configure Cloudflare R2 credentials first' : 'Upload files'}
              >
                <Upload className="size-4" aria-hidden="true" />
                <span>Upload Files</span>
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="sr-only"
                aria-label="Select files to upload"
                onChange={(e) => {
                  handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={replaceInputRef}
                type="file"
                className="sr-only"
                aria-label="Select replacement file version"
                onChange={(e) => {
                  if (replaceTargetFile) {
                    handleFilesSelected(e.target.files, replaceTargetFile.id);
                    setReplaceTargetFile(null);
                  }
                  e.target.value = '';
                }}
              />
            </>
          ) : null}
        </div>
      </div>

      {!r2Configured ? (
        <IntegrationBanner
          title="Cloudflare R2 Private Storage Not Configured"
          description="Direct browser-to-R2 uploads and signed previews require Cloudflare R2 credentials. Metadata browsing remains functional locally."
          missingVars={[
            'R2_ACCOUNT_ID',
            'R2_PRIVATE_BUCKET',
            'R2_PRIVATE_ACCESS_KEY_ID',
            'R2_PRIVATE_SECRET_ACCESS_KEY',
          ]}
          docsHint="See docs/CLOUDFLARE-R2-SETUP.md"
        />
      ) : null}

      {/* Storage Quota Bar */}
      {storage ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium text-foreground">Tracked Storage Usage</span>
            <span className="tabular-nums text-muted-foreground">
              {formatBytes(storage.totalTrackedBytes)} of {formatBytes(storage.quotaBytes)} (
              {storage.usedPercent}%)
            </span>
          </div>
          <Progress
            value={storage.usedPercent}
            aria-label="Tracked workspace storage usage"
            indicatorClassName={
              storage.warningLevel === 'critical' || storage.warningLevel === 'exceeded'
                ? 'bg-destructive'
                : storage.warningLevel === 'warning'
                  ? 'bg-warning'
                  : 'bg-primary'
            }
          />
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>Active: {formatBytes(storage.activeFilesBytes)}</span>
            <span>Versions: {formatBytes(storage.previousVersionsBytes)}</span>
            <span>Trash: {formatBytes(storage.trashedBytes)}</span>
            <span>Pending: {formatBytes(storage.pendingUploadsBytes)}</span>
          </div>
        </div>
      ) : null}

      {/* Breadcrumbs when inside folders */}
      {view === 'all' && (folderId || (data?.breadcrumbs.length ?? 0) > 0) ? (
        <nav aria-label="Folder breadcrumbs" className="flex flex-wrap items-center gap-1 text-sm">
          <Link href="/drive" className="text-muted-foreground hover:text-foreground">
            Drive Root
          </Link>
          {data?.breadcrumbs.map((crumb) => (
            <React.Fragment key={crumb.id}>
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <Link
                href={`/drive/folders/${crumb.id}`}
                className="font-medium text-foreground hover:underline"
              >
                {crumb.name}
              </Link>
            </React.Fragment>
          ))}
        </nav>
      ) : null}

      {/* Active Upload Queue */}
      {uploads.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Upload Queue</h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setUploads((prev) => prev.filter((u) => u.status === 'uploading' || u.status === 'verifying'))}
            >
              Clear finished
            </Button>
          </div>
          {uploads.map((task) => (
            <div
              key={task.localId}
              className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-subtle p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">{task.file.name}</span>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-muted-foreground">
                    {task.status === 'verifying'
                      ? 'Verifying signature…'
                      : task.status === 'done'
                        ? 'Complete'
                        : task.status === 'error'
                          ? task.error
                          : task.status === 'cancelled'
                            ? 'Cancelled'
                            : `${task.progress}%`}
                  </span>
                  {task.status === 'uploading' || task.status === 'queued' ? (
                    <button
                      type="button"
                      onClick={() => void cancelUpload(task)}
                      aria-label={`Cancel upload ${task.file.name}`}
                      className="rounded p-1 text-muted-foreground hover:bg-surface hover:text-foreground"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
              <Progress value={task.progress} />
            </div>
          ))}
        </div>
      ) : null}

      {/* Toolbar: Search, Filters, Sort, Layout */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 flex-1 sm:min-w-56">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search filename, description, or tag…"
            aria-label="Search files"
            className="pl-9"
          />
        </div>

        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Filter by category">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Categories</SelectItem>
            {DEFAULT_DRIVE_CATEGORIES.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={extFilter} onValueChange={setExtFilter}>
          <SelectTrigger className="w-full sm:w-32" aria-label="Filter by file type">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Types</SelectItem>
            {['pdf', 'png', 'jpg', 'docx', 'xlsx', 'pptx', 'txt', 'csv', 'zip'].map((ext) => (
              <SelectItem key={ext} value={ext}>
                .{ext.toUpperCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-1.5">
          <Select
            value={sortBy}
            onValueChange={(val) => setSortBy(val as 'name' | 'size' | 'type' | 'updated')}
          >
            <SelectTrigger className="w-32" aria-label="Sort files by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated">Modified</SelectItem>
              <SelectItem value="name">Name</SelectItem>
              <SelectItem value="size">Size</SelectItem>
              <SelectItem value="type">Type</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            aria-label={`Sort direction ${sortDir === 'asc' ? 'ascending' : 'descending'}`}
          >
            <ArrowUpDown className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant={viewMode === 'list' ? 'secondary' : 'ghost'}
            size="icon"
            onClick={() => setViewMode('list')}
            aria-label="List view"
          >
            <List className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
            size="icon"
            onClick={() => setViewMode('grid')}
            aria-label="Grid view"
          >
            <LayoutGrid className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-accent-soft px-4 py-2.5 text-sm">
          <span className="font-medium text-accent-soft-foreground tabular-nums">
            {selectedIds.size} item(s) selected
          </span>
          <div className="flex items-center gap-2">
            {view !== 'trash' ? (
              <Button size="sm" variant="destructive" onClick={() => void handleBulkTrash()}>
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>Move to Trash</span>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => setSelectedIds(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      {/* Drag Overlay Hint */}
      {dragActive ? (
        <div className="rounded-xl border-2 border-dashed border-primary bg-accent-soft/60 p-8 text-center text-sm font-medium text-accent-soft-foreground">
          Drop files here to upload directly to Cloudflare R2
        </div>
      ) : null}

      {/* Loading / Error / Content */}
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full" />
          ))}
        </div>
      ) : isError ? (
        <IntegrationBanner
          variant="error"
          title="Could not load Drive items"
          description={error instanceof Error ? error.message : 'Database request failed.'}
          onRetry={() => void refetch()}
        />
      ) : (data?.folders.length ?? 0) === 0 && (data?.files.length ?? 0) === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface px-6 py-14 text-center">
          <Folder className="size-10 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-foreground">No items here yet</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {view === 'trash'
              ? 'Deleted files appear here for recovery before permanent deletion.'
              : 'Create a folder or drag and drop documents, certificates, or archives to upload privately.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Folders */}
          {(data?.folders.length ?? 0) > 0 ? (
            <section aria-label="Folders" className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">Folders</h2>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {data!.folders.map((folder) => (
                  <Link
                    key={folder.id}
                    href={`/drive/folders/${folder.id}`}
                    className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3.5 transition-colors hover:bg-surface-subtle"
                  >
                    <Folder className="size-5 shrink-0 text-primary" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{folder.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{folder.category}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Files */}
          {(data?.files.length ?? 0) > 0 ? (
            <section aria-label="Files" className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">Files</h2>

              {viewMode === 'grid' ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {data!.files.map((file) => {
                    const Icon = getFileIcon(file.extension);
                    const checked = selectedIds.has(file.id);
                    return (
                      <div
                        key={file.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              aria-label={`Select ${file.name}`}
                              onChange={(e) => {
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(file.id);
                                  else next.delete(file.id);
                                  return next;
                                });
                              }}
                              className="size-4 rounded border-border-strong accent-primary"
                            />
                            <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                            <button
                              type="button"
                              onClick={() => setDetailFileId(file.id)}
                              className="min-w-0 truncate text-left text-sm font-medium text-foreground hover:underline"
                            >
                              {file.name}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void toggleFavorite(file)}
                            aria-label={file.isFavorite ? 'Remove favorite' : 'Mark favorite'}
                            className="shrink-0 rounded p-1 text-muted-foreground hover:text-warning"
                          >
                            <Star
                              className={`size-4 ${file.isFavorite ? 'fill-warning text-warning' : ''}`}
                              aria-hidden="true"
                            />
                          </button>
                        </div>

                        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                          <span>{formatBytes(file.sizeBytes)}</span>
                          <span>{formatRelativeTime(file.updatedAt)}</span>
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                          <Badge variant="secondary">{file.category}</Badge>
                          <div className="flex items-center gap-1">
                            {PREVIEWABLE_EXTENSIONS.has(file.extension.toLowerCase()) &&
                            view !== 'trash' ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Preview ${file.name}`}
                                onClick={() => void handleOpenAccess(file, 'preview')}
                              >
                                <Eye className="size-4" aria-hidden="true" />
                              </Button>
                            ) : null}
                            {view !== 'trash' ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Download ${file.name}`}
                                onClick={() => void handleOpenAccess(file, 'download')}
                              >
                                <Download className="size-4" aria-hidden="true" />
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Restore ${file.name}`}
                                onClick={() => void handleRestoreFile(file)}
                              >
                                <RotateCcw className="size-4" aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border bg-surface">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-muted-foreground">
                        <th className="w-10 px-3 py-2.5">
                          <span className="sr-only">Select</span>
                        </th>
                        <th className="px-3 py-2.5">Name</th>
                        <th className="hidden px-3 py-2.5 md:table-cell">Category</th>
                        <th className="px-3 py-2.5">Size</th>
                        <th className="hidden px-3 py-2.5 sm:table-cell">Modified</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data!.files.map((file) => {
                        const Icon = getFileIcon(file.extension);
                        const checked = selectedIds.has(file.id);
                        return (
                          <tr key={file.id} className="hover:bg-surface-subtle/40">
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                aria-label={`Select ${file.name}`}
                                onChange={(e) => {
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(file.id);
                                    else next.delete(file.id);
                                    return next;
                                  });
                                }}
                                className="size-4 rounded border-border-strong accent-primary"
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                                <button
                                  type="button"
                                  onClick={() => setDetailFileId(file.id)}
                                  className="max-w-64 truncate text-left font-medium text-foreground hover:underline sm:max-w-md"
                                >
                                  {file.name}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void toggleFavorite(file)}
                                  aria-label={file.isFavorite ? 'Remove favorite' : 'Mark favorite'}
                                  className="shrink-0 text-muted-foreground hover:text-warning"
                                >
                                  <Star
                                    className={`size-3.5 ${file.isFavorite ? 'fill-warning text-warning' : ''}`}
                                    aria-hidden="true"
                                  />
                                </button>
                              </div>
                            </td>
                            <td className="hidden px-3 py-2.5 md:table-cell">
                              <Badge variant="secondary">{file.category}</Badge>
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground tabular-nums">
                              {formatBytes(file.sizeBytes)}
                            </td>
                            <td className="hidden px-3 py-2.5 text-muted-foreground tabular-nums sm:table-cell">
                              {formatRelativeTime(file.updatedAt)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Actions for ${file.name}`}
                                  >
                                    <MoreVertical className="size-4" aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {view !== 'trash' ? (
                                    <>
                                      {PREVIEWABLE_EXTENSIONS.has(file.extension.toLowerCase()) ? (
                                        <DropdownMenuItem
                                          onClick={() => void handleOpenAccess(file, 'preview')}
                                        >
                                          <Eye className="size-4" aria-hidden="true" />
                                          <span>Preview</span>
                                        </DropdownMenuItem>
                                      ) : null}
                                      <DropdownMenuItem
                                        onClick={() => void handleOpenAccess(file, 'download')}
                                      >
                                        <Download className="size-4" aria-hidden="true" />
                                        <span>Download</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => setDetailFileId(file.id)}>
                                        <FileText className="size-4" aria-hidden="true" />
                                        <span>Details & Versions</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => {
                                          setRenameTarget(file);
                                          setRenameValue(file.name);
                                        }}
                                      >
                                        <Pencil className="size-4" aria-hidden="true" />
                                        <span>Rename</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => {
                                          setMoveTarget(file);
                                          setMoveDestFolderId(file.folderId ?? 'ROOT');
                                        }}
                                      >
                                        <FolderInput className="size-4" aria-hidden="true" />
                                        <span>Move</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => void handleCopyFile(file)}>
                                        <Copy className="size-4" aria-hidden="true" />
                                        <span>Make a Copy</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => {
                                          setReplaceTargetFile(file);
                                          replaceInputRef.current?.click();
                                        }}
                                      >
                                        <RefreshCw className="size-4" aria-hidden="true" />
                                        <span>Replace (New Version)</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        destructive
                                        onClick={() => void handleTrashFile(file)}
                                      >
                                        <Trash2 className="size-4" aria-hidden="true" />
                                        <span>Move to Trash</span>
                                      </DropdownMenuItem>
                                    </>
                                  ) : (
                                    <>
                                      <DropdownMenuItem
                                        onClick={() => void handleRestoreFile(file)}
                                      >
                                        <RotateCcw className="size-4" aria-hidden="true" />
                                        <span>Restore</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        destructive
                                        onClick={() => setPermanentDeleteTarget(file)}
                                      >
                                        <Trash2 className="size-4" aria-hidden="true" />
                                        <span>Delete Permanently</span>
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}

      {/* New Folder Dialog */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Folder</DialogTitle>
            <DialogDescription>
              Organize files in database-managed folders without moving R2 object keys.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateFolder} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-folder-name">Folder Name</Label>
              <Input
                id="new-folder-name"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="B.Tech Marksheets…"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-folder-category">Category</Label>
              <Select value={newFolderCategory} onValueChange={setNewFolderCategory}>
                <SelectTrigger id="new-folder-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEFAULT_DRIVE_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewFolderOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingFolder}>
                {creatingFolder ? 'Creating…' : 'Create Folder'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename File</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rename-file-input">File Name</Label>
              <Input
                id="rename-file-input"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRenameTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Name</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Move Dialog */}
      <Dialog open={Boolean(moveTarget)} onOpenChange={(o) => !o && setMoveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move File</DialogTitle>
            <DialogDescription>Select a destination folder.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleMoveSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="move-folder-select">Destination</Label>
              <Select value={moveDestFolderId} onValueChange={setMoveDestFolderId}>
                <SelectTrigger id="move-folder-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ROOT">Drive Root</SelectItem>
                  {(data?.folders ?? []).map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setMoveTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">Move File</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* File Details, Tags, Version History & Activity Modal */}
      <Dialog open={Boolean(detailFileId)} onOpenChange={(o) => !o && setDetailFileId(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detailQuery.data?.file.name ?? 'File Details'}</DialogTitle>
            <DialogDescription>
              Private metadata, version history, and file audit trail.
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : detailQuery.data ? (
            <FileDetailsEditor
              key={detailQuery.data.file.id}
              file={detailQuery.data.file}
              versions={detailQuery.data.versions}
              onSave={handleSaveDetails}
              onDownloadVersion={(verId) =>
                void handleOpenAccess(detailQuery.data!.file, 'download', verId)
              }
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Sandboxed File Preview Modal */}
      <Dialog open={Boolean(previewState)} onOpenChange={(o) => !o && setPreviewState(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{previewState?.file.name}</DialogTitle>
            <DialogDescription>
              Short-lived signed preview · Files are never executed in workspace origin.
            </DialogDescription>
          </DialogHeader>
          {previewState ? (
            previewState.textContent !== undefined ? (
              <pre className="max-h-[65dvh] overflow-auto rounded-lg border border-border bg-surface-subtle p-4 font-mono text-xs text-foreground">
                {previewState.textContent}
              </pre>
            ) : ['png', 'jpg', 'jpeg', 'webp'].includes(previewState.file.extension.toLowerCase()) ? (
              <div className="flex max-h-[70dvh] items-center justify-center overflow-auto rounded-lg bg-surface-subtle p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewState.url}
                  alt={previewState.file.name}
                  referrerPolicy="no-referrer"
                  className="max-h-[65dvh] w-auto rounded object-contain"
                />
              </div>
            ) : (
              <iframe
                src={previewState.url}
                title={previewState.file.name}
                className="h-[70dvh] w-full rounded-lg border border-border bg-white"
              />
            )
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Permanent Deletion Confirmation */}
      <ConfirmActionDialog
        open={Boolean(permanentDeleteTarget)}
        onOpenChange={(o) => !o && setPermanentDeleteTarget(null)}
        title="Permanently delete file?"
        description={`This removes "${permanentDeleteTarget?.name ?? ''}" and all stored versions from Cloudflare R2 and D1. This action cannot be undone.`}
        confirmLabel="Delete Permanently"
        destructive
        busy={deletingPermanent}
        onConfirm={handlePermanentDelete}
      />
    </div>
  );
}

function FileDetailsEditor({
  file,
  versions,
  onSave,
  onDownloadVersion,
}: {
  file: FileRecord;
  versions: FileVersionRecord[];
  onSave: (payload: { category: string; description: string; tags: string[] }) => Promise<void>;
  onDownloadVersion: (versionId: string) => void;
}) {
  const [editDesc, setEditDesc] = React.useState(file.description ?? '');
  const [editTags, setEditTags] = React.useState((file.tags ?? []).map((t) => t.name).join(', '));
  const [editCategory, setEditCategory] = React.useState(file.category);

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-3 text-xs tabular-nums sm:grid-cols-4">
        <div>
          <p className="text-muted-foreground">Size</p>
          <p className="mt-0.5 font-medium">{formatBytes(file.sizeBytes)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Detected Type</p>
          <p className="mt-0.5 truncate font-medium">{file.detectedMime}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Created</p>
          <p className="mt-0.5 font-medium">{formatDateTime(file.createdAt)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">SHA-256</p>
          <p className="mt-0.5 truncate font-mono">{file.checksumSha256.slice(0, 14)}…</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="detail-category">Category</Label>
          <Select value={editCategory} onValueChange={setEditCategory}>
            <SelectTrigger id="detail-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEFAULT_DRIVE_CATEGORIES.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="detail-tags">Tags (comma-separated)</Label>
          <Input
            id="detail-tags"
            value={editTags}
            onChange={(e) => setEditTags(e.target.value)}
            placeholder="semester-6, marksheet, official…"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="detail-description">Description</Label>
        <Textarea
          id="detail-description"
          value={editDesc}
          onChange={(e) => setEditDesc(e.target.value)}
          placeholder="Optional private notes about this file…"
        />
      </div>

      <div className="flex justify-end">
        <Button
          onClick={() =>
            void onSave({
              category: editCategory,
              description: editDesc,
              tags: editTags
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
            })
          }
        >
          Save Metadata
        </Button>
      </div>

      <div className="border-t border-border pt-3">
        <h4 className="text-xs font-semibold text-foreground">Versions ({versions.length})</h4>
        <ul className="mt-2 flex flex-col gap-1.5">
          {versions.map((ver) => (
            <li
              key={ver.id}
              className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
            >
              <div>
                <span className="font-medium">v{ver.versionNumber}</span>
                <span className="ml-2 text-muted-foreground">
                  {formatBytes(ver.sizeBytes)} · {formatDateTime(ver.createdAt)}
                </span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onDownloadVersion(ver.id)}>
                <Download className="size-3.5" aria-hidden="true" />
                <span>Download</span>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
