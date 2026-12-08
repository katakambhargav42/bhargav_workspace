'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  FolderUp,
  GitBranch,
  GitCommit,
  Lock,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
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
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-provider';
import {
  MAX_GITHUB_SINGLE_FILE_BYTES,
  MAX_GITHUB_UPLOAD_FILE_COUNT,
  MAX_GITHUB_UPLOAD_REQUEST_BYTES,
} from '@/lib/constants';
import { formatBytes } from '@/lib/utils';
import {
  isAllowedGitHubUploadFilename,
  isBinaryFilename,
  isSensitiveCommitPath,
  isValidRepoPath,
  normalizeRepoRelativePath,
  resolveDuplicateRepoPath,
} from '@/server/github/safety';

export type DuplicateResolution = 'fail' | 'replace' | 'rename' | 'skip';

export interface UploadCommitResult {
  sha: string;
  htmlUrl: string;
  message: string;
  filesCommitted: Array<{
    path: string;
    changeType: 'added' | 'modified';
    checksumSha256: string;
    sizeBytes: number;
  }>;
  skippedPaths: string[];
}

export interface StagedUploadItem {
  id: string;
  file: File;
  relativePath: string;
  isBinary: boolean;
  duplicateStrategy: DuplicateResolution;
}

export interface UploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: string;
  repo: string;
  repoPrivate: boolean;
  branch: string;
  branchSha: string;
  isProtectedBranch: boolean;
  initialDestinationDir: string;
  availableDirs: string[];
  existingFiles: Array<{ path: string; sha: string; size: number }>;
  initialMode?: 'files' | 'folder' | 'replace';
  initialFiles?: File[];
  replaceTargetPath?: string;
  onCreateFeatureBranch?: () => void;
  onCommitSuccess: (result: UploadCommitResult) => void;
}

const ROOT_DIR_SENTINEL = '__root__';
const RASTER_PREVIEW_RE = /\.(png|jpg|jpeg|webp|ico|gif)$/i;

async function readDroppedEntries(dataTransfer: DataTransfer): Promise<Array<{ file: File; relativePath: string }>> {
  const items = Array.from(dataTransfer.items ?? []);
  const results: Array<{ file: File; relativePath: string }> = [];

  type WebkitEntry = {
    isFile: boolean;
    isDirectory: boolean;
    name: string;
    fullPath: string;
    file: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
    createReader: () => { readEntries: (cb: (entries: WebkitEntry[]) => void, err?: (e: unknown) => void) => void };
  };

  async function walkEntry(entry: WebkitEntry, prefix: string): Promise<void> {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => {
        entry.file(resolve, reject);
      });
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      results.push({ file, relativePath: rel });
      return;
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      while (true) {
        const batch = await new Promise<WebkitEntry[]>((resolve, reject) => {
          reader.readEntries(resolve, reject);
        });
        if (batch.length === 0) break;
        for (const child of batch) {
          await walkEntry(child, nextPrefix);
        }
      }
    }
  }

  let usedWebkitEntries = false;
  for (const item of items) {
    const withEntry = item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null };
    if (typeof withEntry.webkitGetAsEntry === 'function') {
      const entry = withEntry.webkitGetAsEntry();
      if (entry) {
        usedWebkitEntries = true;
        await walkEntry(entry as unknown as WebkitEntry, '');
      }
    }
  }

  if (!usedWebkitEntries) {
    for (const file of Array.from(dataTransfer.files ?? [])) {
      const rel =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      results.push({ file, relativePath: rel });
    }
  }

  return results;
}

function buildInitialStagedItems(
  initialFiles: File[] | undefined,
  replaceTargetPath: string | undefined,
  destinationDir: string,
  existingMap: Map<string, { path: string; sha: string; size: number }>,
): StagedUploadItem[] {
  if (!initialFiles || initialFiles.length === 0) return [];
  const prefix = destinationDir ? `${destinationDir.replace(/^\/+|\/+$/g, '')}/` : '';
  return initialFiles.slice(0, MAX_GITHUB_UPLOAD_FILE_COUNT).map((file, idx) => {
    const rawRel = replaceTargetPath
      ? replaceTargetPath.split('/').pop() || file.name
      : (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const relativePath = normalizeRepoRelativePath(rawRel) || file.name;
    const targetPath = replaceTargetPath ?? `${prefix}${relativePath}`;
    const hasConflict = existingMap.has(targetPath);
    return {
      id: `${Date.now()}-${idx}-${file.name}`,
      file,
      relativePath,
      isBinary: isBinaryFilename(relativePath),
      duplicateStrategy: replaceTargetPath ? 'replace' : hasConflict ? 'fail' : 'replace',
    };
  });
}

function SelectedFilePreview({ item }: { item: StagedUploadItem }) {
  const isRaster = RASTER_PREVIEW_RE.test(item.relativePath);
  const [previewState, setPreviewState] = React.useState<{
    objectUrl: string | null;
    textSnippet: string | null;
  }>({ objectUrl: null, textSnippet: null });

  React.useEffect(() => {
    let active = true;
    let url: string | null = null;

    if (isRaster && item.file.size <= 2 * 1024 * 1024) {
      url = URL.createObjectURL(item.file);
      const nextUrl = url;
      void Promise.resolve().then(() => {
        if (active) {
          setPreviewState({ objectUrl: nextUrl, textSnippet: null });
        }
      });
    } else if (!item.isBinary && item.file.size <= 128 * 1024) {
      void item.file.slice(0, 800).text().then((txt) => {
        if (active) {
          setPreviewState({ objectUrl: null, textSnippet: txt });
        }
      });
    }

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [isRaster, item.file, item.isBinary]);

  if (previewState.objectUrl) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={previewState.objectUrl}
        alt={item.relativePath}
        className="size-10 shrink-0 rounded-md border border-border object-cover"
      />
    );
  }

  if (previewState.textSnippet !== null) {
    return (
      <div
        className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle text-primary"
        title={previewState.textSnippet.slice(0, 200)}
      >
        <FileCode2 className="size-4" aria-hidden="true" />
      </div>
    );
  }

  if (item.relativePath.toLowerCase().endsWith('.pdf')) {
    return (
      <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle text-warning">
        <FileText className="size-4" aria-hidden="true" />
      </div>
    );
  }

  if (item.relativePath.toLowerCase().endsWith('.zip')) {
    return (
      <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle text-muted-foreground">
        <FileArchive className="size-4" aria-hidden="true" />
      </div>
    );
  }

  if (item.isBinary) {
    return (
      <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle text-muted-foreground">
        <FileImage className="size-4" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle text-muted-foreground">
      <FileCode2 className="size-4" aria-hidden="true" />
    </div>
  );
}

export function UploadDialog({ open, ...props }: UploadDialogProps) {
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      {open ? <UploadDialogInner {...props} /> : null}
    </Dialog>
  );
}

function UploadDialogInner({
  onOpenChange,
  owner,
  repo,
  repoPrivate,
  branch,
  branchSha,
  isProtectedBranch,
  initialDestinationDir,
  availableDirs,
  existingFiles,
  initialMode = 'files',
  initialFiles,
  replaceTargetPath,
  onCreateFeatureBranch,
  onCommitSuccess,
}: Omit<UploadDialogProps, 'open'>) {
  const { notify } = useToast();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const folderInputRef = React.useRef<HTMLInputElement | null>(null);
  const activeXhrRef = React.useRef<XMLHttpRequest | null>(null);

  const existingFileMap = React.useMemo(() => {
    const map = new Map<string, { path: string; sha: string; size: number }>();
    for (const file of existingFiles) {
      map.set(file.path, file);
    }
    return map;
  }, [existingFiles]);

  const initialDirClean = replaceTargetPath
    ? replaceTargetPath.split('/').slice(0, -1).join('/')
    : initialDestinationDir;

  const [destinationDir, setDestinationDir] = React.useState(initialDirClean);
  const [stagedItems, setStagedItems] = React.useState<StagedUploadItem[]>(() =>
    buildInitialStagedItems(initialFiles, replaceTargetPath, initialDirClean, existingFileMap),
  );
  const [dragOver, setDragOver] = React.useState(false);
  const [commitMessage, setCommitMessage] = React.useState(() =>
    replaceTargetPath
      ? `Replace ${replaceTargetPath.split('/').pop()}`
      : initialFiles && initialFiles.length > 0
        ? `Upload ${initialFiles.length} file${initialFiles.length === 1 ? '' : 's'}`
        : '',
  );
  const [commitDescription, setCommitDescription] = React.useState('');
  const [uploadStatus, setUploadStatus] = React.useState<
    'idle' | 'uploading' | 'error' | 'cancelled' | 'success'
  >('idle');
  const [uploadProgress, setUploadProgress] = React.useState(0);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [commitConfirmOpen, setCommitConfirmOpen] = React.useState(false);
  const [commitResult, setCommitResult] = React.useState<UploadCommitResult | null>(null);
  const [rejectedSelectionErrors, setRejectedSelectionErrors] = React.useState<string[]>([]);

  React.useEffect(() => {
    return () => {
      activeXhrRef.current?.abort();
    };
  }, []);

  const appendFiles = React.useCallback(
    (incoming: Array<{ file: File; relativePath: string }>) => {
      const nextErrors: string[] = [];
      const prefix = destinationDir ? `${destinationDir.replace(/^\/+|\/+$/g, '')}/` : '';

      setStagedItems((prev) => {
        const list = replaceTargetPath ? [] : [...prev];
        const source = replaceTargetPath ? incoming.slice(0, 1) : incoming;

        for (const entry of source) {
          if (list.length >= MAX_GITHUB_UPLOAD_FILE_COUNT) {
            nextErrors.push(`Maximum ${MAX_GITHUB_UPLOAD_FILE_COUNT} files per commit exceeded.`);
            break;
          }
          const rawRel = replaceTargetPath
            ? replaceTargetPath.split('/').pop() || entry.file.name
            : entry.relativePath;
          const cleanRel = normalizeRepoRelativePath(rawRel);
          if (!isValidRepoPath(cleanRel)) {
            nextErrors.push(`"${rawRel}" has an invalid relative path.`);
            continue;
          }
          const fullRepoPath = replaceTargetPath ?? `${prefix}${cleanRel}`;
          if (isSensitiveCommitPath(fullRepoPath)) {
            nextErrors.push(`"${fullRepoPath}" is blocked by secret/workflow protection.`);
            continue;
          }
          const allowedCheck = isAllowedGitHubUploadFilename(cleanRel);
          if (!allowedCheck.allowed) {
            nextErrors.push(allowedCheck.reason ?? `"${cleanRel}" has an unsupported file type.`);
            continue;
          }

          const duplicateIdx = list.findIndex((item) => item.relativePath === cleanRel);
          const hasExisting = existingFileMap.has(fullRepoPath);
          const item: StagedUploadItem = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${cleanRel}`,
            file: entry.file,
            relativePath: cleanRel,
            isBinary: isBinaryFilename(cleanRel),
            duplicateStrategy: replaceTargetPath ? 'replace' : hasExisting ? 'fail' : 'replace',
          };

          if (duplicateIdx >= 0) {
            list[duplicateIdx] = item;
          } else {
            list.push(item);
          }
        }
        return list;
      });

      setRejectedSelectionErrors(nextErrors);
      setErrorMessage(null);
      setUploadStatus('idle');
    },
    [destinationDir, existingFileMap, replaceTargetPath],
  );

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    appendFiles(
      files.map((file) => ({
        file,
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      })),
    );
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = await readDroppedEntries(e.dataTransfer);
    if (dropped.length > 0) {
      appendFiles(dropped);
    }
  };

  const resolvedRows = React.useMemo(() => {
    const existingSet = new Set(Array.from(existingFileMap.keys()).map((p) => p.toLowerCase()));
    const prefix = destinationDir ? `${destinationDir.replace(/^\/+|\/+$/g, '')}/` : '';

    return stagedItems.map((item) => {
      const targetPath = replaceTargetPath ?? `${prefix}${item.relativePath}`;
      const existing = existingFileMap.get(targetPath);
      const isConflict = Boolean(existing);

      let finalPath = targetPath;
      let statusLabel: 'added' | 'modified' | 'renamed' | 'skipped' | 'conflict' = isConflict
        ? 'conflict'
        : 'added';

      if (isConflict) {
        if (item.duplicateStrategy === 'replace') {
          statusLabel = 'modified';
        } else if (item.duplicateStrategy === 'skip') {
          statusLabel = 'skipped';
        } else if (item.duplicateStrategy === 'rename') {
          finalPath = resolveDuplicateRepoPath(targetPath, existingSet);
          existingSet.add(finalPath.toLowerCase());
          statusLabel = 'renamed';
        }
      }

      const oversizedSingle = item.file.size > MAX_GITHUB_SINGLE_FILE_BYTES;
      return {
        item,
        targetPath,
        finalPath,
        existing,
        isConflict,
        statusLabel,
        oversizedSingle,
      };
    });
  }, [destinationDir, existingFileMap, replaceTargetPath, stagedItems]);

  const activeRows = resolvedRows.filter((r) => r.statusLabel !== 'skipped');
  const totalBytes = activeRows.reduce((sum, r) => sum + r.item.file.size, 0);
  const addedCount = resolvedRows.filter(
    (r) => r.statusLabel === 'added' || r.statusLabel === 'renamed',
  ).length;
  const modifiedCount = resolvedRows.filter((r) => r.statusLabel === 'modified').length;
  const skippedCount = resolvedRows.filter((r) => r.statusLabel === 'skipped').length;
  const unresolvedConflictCount = resolvedRows.filter((r) => r.statusLabel === 'conflict').length;
  const hasOversizedSingle = activeRows.some((r) => r.oversizedSingle);
  const exceedsBatchLimit = totalBytes > MAX_GITHUB_UPLOAD_REQUEST_BYTES;
  const exceedsCountLimit = activeRows.length > MAX_GITHUB_UPLOAD_FILE_COUNT;

  const githubDirectUploadUrl = `https://github.com/${owner}/${repo}/upload/${encodeURIComponent(
    branch,
  )}${destinationDir ? `/${destinationDir.split('/').map(encodeURIComponent).join('/')}` : ''}`;

  const canStageCommit =
    !isProtectedBranch &&
    activeRows.length > 0 &&
    unresolvedConflictCount === 0 &&
    !hasOversizedSingle &&
    !exceedsBatchLimit &&
    !exceedsCountLimit &&
    Boolean(commitMessage.trim()) &&
    uploadStatus !== 'uploading';

  const applyAllConflicts = (strategy: DuplicateResolution) => {
    setStagedItems((prev) =>
      prev.map((item, idx) =>
        resolvedRows[idx]?.isConflict ? { ...item, duplicateStrategy: strategy } : item,
      ),
    );
  };

  const executeUpload = () => {
    if (!canStageCommit) return;

    const formData = new FormData();
    const manifest = resolvedRows.map((row, idx) => {
      const fieldKey = `file_${idx}`;
      if (row.item.duplicateStrategy !== 'skip') {
        formData.append(fieldKey, row.item.file, row.item.file.name);
      }
      return {
        fieldKey,
        relativePath: replaceTargetPath
          ? row.targetPath
          : row.item.relativePath,
        duplicateStrategy: row.item.duplicateStrategy,
        existingSha: row.existing?.sha,
      };
    });

    formData.append(
      'metadata',
      JSON.stringify({
        branch,
        destinationDir: replaceTargetPath ? '' : destinationDir,
        expectedBaseSha: branchSha,
        message: commitMessage.trim(),
        description: commitDescription.trim() || undefined,
        manifest,
      }),
    );

    const xhr = new XMLHttpRequest();
    activeXhrRef.current = xhr;
    setUploadStatus('uploading');
    setUploadProgress(5);
    setErrorMessage(null);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 90)));
        setUploadProgress(pct);
      }
    };

    xhr.onload = () => {
      activeXhrRef.current = null;
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
      } catch {
        // non-JSON fallback handled below
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        const commit = parsed.commit as UploadCommitResult;
        setUploadProgress(100);
        setUploadStatus('success');
        setCommitResult(commit);
        notify({
          title: 'Files committed to GitHub',
          description: `${commit.filesCommitted.length} file(s) pushed cleanly (${commit.sha.slice(0, 7)}).`,
          variant: 'success',
        });
        onCommitSuccess(commit);
      } else {
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : `Upload failed with HTTP ${xhr.status}`;
        setUploadStatus('error');
        setUploadProgress(0);
        setErrorMessage(msg);
      }
    };

    xhr.onerror = () => {
      activeXhrRef.current = null;
      setUploadStatus('error');
      setUploadProgress(0);
      setErrorMessage('Network error while uploading files to server.');
    };

    xhr.onabort = () => {
      activeXhrRef.current = null;
      setUploadStatus('cancelled');
      setUploadProgress(0);
      setErrorMessage('Upload was cancelled before committing.');
    };

    xhr.open('POST', `/api/github/repos/${owner}/${repo}/upload`);
    xhr.send(formData);
  };

  const cancelActiveUpload = () => {
    if (activeXhrRef.current) {
      activeXhrRef.current.abort();
    } else {
      setStagedItems([]);
      setErrorMessage(null);
      onOpenChange(false);
    }
  };

  const dirOptions = React.useMemo(() => {
    const set = new Set<string>(availableDirs);
    if (initialDestinationDir) set.add(initialDestinationDir);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [availableDirs, initialDestinationDir]);

  return (
    <>
      <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle className="flex items-center gap-2">
            {initialMode === 'folder' ? (
              <FolderUp className="size-4 text-primary" aria-hidden="true" />
            ) : (
              <Upload className="size-4 text-primary" aria-hidden="true" />
            )}
            <span>
              {replaceTargetPath
                ? `Replace ${replaceTargetPath.split('/').pop()}`
                : initialMode === 'folder'
                  ? 'Upload folder to repository'
                  : 'Upload files to repository'}
            </span>
          </DialogTitle>
          <DialogDescription>
            Target <span className="font-mono text-xs text-foreground">{owner}/{repo}</span> on{' '}
            <span className="font-mono text-xs text-foreground">{branch}</span>. Single files use
            the GitHub Contents API; batches create one atomic Git commit.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {/* Security & Limit Notices */}
          {!repoPrivate ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning-foreground">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <div>
                <span className="font-semibold">Public repository notice:</span> Files committed to{' '}
                <span className="font-mono">{owner}/{repo}</span> will be publicly readable on
                GitHub. Verify files contain no secrets or private documents.
              </div>
            </div>
          ) : null}

          {isProtectedBranch ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning-foreground">
              <div className="flex items-center gap-2">
                <Lock className="size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  Branch <strong className="font-mono">{branch}</strong> is protected. Create a
                  feature branch to upload and commit safely.
                </span>
              </div>
              {onCreateFeatureBranch ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onCreateFeatureBranch();
                  }}
                >
                  <GitBranch className="size-3.5" aria-hidden="true" />
                  Create Feature Branch
                </Button>
              ) : null}
            </div>
          ) : null}

          {commitResult ? (
            <div className="space-y-3 rounded-xl border border-primary/40 bg-accent-soft/50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                <span>Committed to {branch}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Commit SHA:</span>
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-foreground">
                  {commitResult.sha}
                </code>
                <a
                  href={commitResult.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  View commit on GitHub
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </div>
              <ul className="space-y-1 text-xs">
                {commitResult.filesCommitted.map((f) => (
                  <li key={f.path} className="flex items-center justify-between font-mono">
                    <span className="truncate">{f.path}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {f.changeType} • {formatBytes(f.sizeBytes)} • sha256:{f.checksumSha256.slice(0, 8)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Destination Directory & Limits */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="upload-dest-dir">Destination directory</Label>
              {replaceTargetPath ? (
                <Input id="upload-dest-dir" value={replaceTargetPath} disabled className="font-mono text-xs" />
              ) : (
                <Select
                  value={destinationDir ? destinationDir : ROOT_DIR_SENTINEL}
                  onValueChange={(val) =>
                    setDestinationDir(val === ROOT_DIR_SENTINEL ? '' : val)
                  }
                >
                  <SelectTrigger id="upload-dest-dir">
                    <SelectValue placeholder="Repository root (/)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT_DIR_SENTINEL}>Repository root (/)</SelectItem>
                    {dirOptions.map((dir) => (
                      <SelectItem key={dir} value={dir}>
                        {dir}/
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="flex flex-col justify-end rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Upload Limits (Vercel Safe)</span>
              <span className="tabular-nums">
                Max {formatBytes(MAX_GITHUB_SINGLE_FILE_BYTES)}/file • {formatBytes(MAX_GITHUB_UPLOAD_REQUEST_BYTES)}/commit • {MAX_GITHUB_UPLOAD_FILE_COUNT} files max
              </span>
            </div>
          </div>

          {/* Native File Pickers & Dropzone */}
          <input
            ref={fileInputRef}
            type="file"
            multiple={!replaceTargetPath}
            className="sr-only"
            aria-label="Choose files from device"
            onChange={handleFileInput}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            className="sr-only"
            aria-label="Choose folder from device"
            onChange={handleFileInput}
          />

          <div
            role="region"
            aria-label="File upload dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => void handleDrop(e)}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
              dragOver
                ? 'border-primary bg-accent-soft/40'
                : 'border-border bg-surface-subtle/50 hover:border-primary/50'
            }`}
          >
            <Upload className="mb-2 size-6 text-primary" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">
              {replaceTargetPath
                ? 'Drop a replacement file here or choose from your device'
                : 'Drag and drop files or folders here'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Supports PDF, PNG, JPG, WEBP, ICO, DOCX, XLSX, ZIP, HTML, CSS, JS, TS, JSX, TSX, JSON, MD, TXT, Java, Python, C/C++
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose Files
              </Button>
              {!replaceTargetPath ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => folderInputRef.current?.click()}
                >
                  <FolderUp className="size-3.5" aria-hidden="true" />
                  Choose Folder
                </Button>
              ) : null}
            </div>
          </div>

          {rejectedSelectionErrors.length > 0 ? (
            <div className="space-y-1 rounded-lg border border-destructive/40 bg-destructive-soft px-3 py-2 text-xs text-destructive-foreground">
              {rejectedSelectionErrors.map((err, i) => (
                <p key={i}>{err}</p>
              ))}
            </div>
          ) : null}

          {(hasOversizedSingle || exceedsBatchLimit || exceedsCountLimit) ? (
            <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive-soft px-3.5 py-2.5 text-xs text-destructive-foreground">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Payload exceeds serverless upload limits</p>
                  <p className="mt-0.5">
                    Selected {activeRows.length} file(s) totaling {formatBytes(totalBytes)}. Remove files
                    or upload large assets directly on GitHub.
                  </p>
                </div>
              </div>
              <a
                href={githubDirectUploadUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium underline"
              >
                Upload directly on GitHub
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
          ) : null}

          {/* Selected Files & Duplicate Resolution */}
          {resolvedRows.length > 0 ? (
            <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-medium tabular-nums">
                  <span>{resolvedRows.length} selected</span>
                  <Badge variant="outline">Added: {addedCount}</Badge>
                  {modifiedCount > 0 ? <Badge variant="warning">Replaced: {modifiedCount}</Badge> : null}
                  {skippedCount > 0 ? <Badge variant="outline">Skipped: {skippedCount}</Badge> : null}
                  <span className="text-muted-foreground">Total: {formatBytes(totalBytes)}</span>
                </div>
                {unresolvedConflictCount > 0 && !replaceTargetPath ? (
                  <div className="flex items-center gap-1">
                    <span className="text-warning">Duplicates:</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => applyAllConflicts('replace')}>
                      Replace all
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => applyAllConflicts('rename')}>
                      Rename all
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => applyAllConflicts('skip')}>
                      Skip all
                    </Button>
                  </div>
                ) : null}
              </div>

              <ul className="max-h-60 divide-y divide-border overflow-y-auto">
                {resolvedRows.map((row) => (
                  <li key={row.item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <SelectedFilePreview item={row.item} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono font-medium text-foreground">
                          {row.finalPath}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-muted-foreground tabular-nums">
                          <span>{formatBytes(row.item.file.size)}</span>
                          <Badge variant="outline">{row.item.isBinary ? 'Binary' : 'Text'}</Badge>
                          {row.oversizedSingle ? (
                            <Badge variant="destructive">Too large (&gt;{formatBytes(MAX_GITHUB_SINGLE_FILE_BYTES)})</Badge>
                          ) : row.statusLabel === 'conflict' ? (
                            <Badge variant="warning">Exists at destination</Badge>
                          ) : row.statusLabel === 'modified' ? (
                            <Badge variant="warning">Modified (Replace)</Badge>
                          ) : row.statusLabel === 'renamed' ? (
                            <Badge variant="default">Renamed copy</Badge>
                          ) : row.statusLabel === 'skipped' ? (
                            <Badge variant="outline">Skipped</Badge>
                          ) : (
                            <Badge variant="default">Added</Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {row.isConflict && !replaceTargetPath ? (
                        <Select
                          value={row.item.duplicateStrategy}
                          onValueChange={(val: DuplicateResolution) =>
                            setStagedItems((prev) =>
                              prev.map((p) =>
                                p.id === row.item.id ? { ...p, duplicateStrategy: val } : p,
                              ),
                            )
                          }
                        >
                          <SelectTrigger className="h-8 w-32 text-xs" aria-label={`Duplicate action for ${row.targetPath}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="fail">Choose action…</SelectItem>
                            <SelectItem value="replace">Replace existing</SelectItem>
                            <SelectItem value="rename">Rename incoming</SelectItem>
                            <SelectItem value="skip">Skip file</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : null}

                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove ${row.item.relativePath}`}
                        onClick={() =>
                          setStagedItems((prev) => prev.filter((p) => p.id !== row.item.id))
                        }
                      >
                        <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Commit Message & Description */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="upload-commit-msg">Commit message</Label>
              <Input
                id="upload-commit-msg"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder={
                  activeRows.length === 1
                    ? `Add ${activeRows[0]?.finalPath.split('/').pop()}`
                    : 'Add uploaded repository files'
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="upload-commit-desc">Optional description</Label>
              <Textarea
                id="upload-commit-desc"
                rows={2}
                value={commitDescription}
                onChange={(e) => setCommitDescription(e.target.value)}
                placeholder="Explain why these files were added or updated..."
              />
            </div>
          </div>

          {uploadStatus === 'uploading' ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-surface-subtle p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">Uploading and creating GitHub commit…</span>
                <span className="tabular-nums text-muted-foreground">{uploadProgress}%</span>
              </div>
              <Progress value={uploadProgress} />
            </div>
          ) : null}

          {errorMessage ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive-soft px-3.5 py-2.5 text-xs text-destructive-foreground">
              <span>{errorMessage}</span>
              <Button type="button" size="sm" variant="outline" onClick={executeUpload}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Retry
              </Button>
            </div>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border px-6 py-3.5">
          <Button type="button" variant="outline" onClick={cancelActiveUpload}>
            <X className="size-3.5" aria-hidden="true" />
            {uploadStatus === 'uploading'
              ? 'Cancel Upload'
              : uploadStatus === 'success'
                ? 'Close'
                : 'Cancel'}
          </Button>
          {uploadStatus !== 'success' ? (
            <Button
              type="button"
              disabled={!canStageCommit}
              onClick={() => setCommitConfirmOpen(true)}
            >
              <GitCommit className="size-3.5" aria-hidden="true" />
              Commit &amp; Push
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>

      <ConfirmActionDialog
        open={commitConfirmOpen}
        onOpenChange={setCommitConfirmOpen}
        title="Commit uploaded files to GitHub?"
        description={`This will commit ${activeRows.length} file(s) (${formatBytes(totalBytes)}) to ${owner}/${repo} branch "${branch}".`}
        confirmLabel="Commit & Push"
        onConfirm={() => {
          setCommitConfirmOpen(false);
          executeUpload();
        }}
      />
    </>
  );
}
