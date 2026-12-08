import crypto from 'node:crypto';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { PREVIEWABLE_EXTENSIONS, PRESIGNED_DOWNLOAD_TTL_SECONDS } from '@/lib/constants';
import { slugify } from '@/lib/utils';
import { getDbClient } from '@/server/db/client';
import {
  copyR2Object,
  createPresignedDownloadUrl,
  deleteR2Object,
} from '@/server/r2/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import { assertQuotaAvailable, getStorageBreakdown } from '@/server/storage/quota';
import type {
  AuditLogRecord,
  FileRecord,
  FileVersionRecord,
  FolderRecord,
  StorageBreakdown,
  TagRecord,
} from '@/types/workspace';
import { mapFileRow, type RawFileRow } from './uploads';

interface RawFolderRow {
  id: string;
  user_id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  category: string;
  color: string | null;
  is_favorite: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapFolderRow(row: RawFolderRow): FolderRecord {
  return {
    id: row.id,
    userId: row.user_id,
    parentId: row.parent_id,
    name: row.name,
    slug: row.slug,
    category: row.category,
    color: row.color,
    isFavorite: Boolean(row.is_favorite),
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface DriveListQuery {
  userId: string;
  folderId?: string | null;
  view?: 'all' | 'documents' | 'favorites' | 'recent' | 'trash';
  category?: string;
  extension?: string;
  search?: string;
  sortBy?: 'name' | 'size' | 'type' | 'updated';
  sortDir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export async function listDriveItems(query: DriveListQuery): Promise<{
  folders: FolderRecord[];
  files: FileRecord[];
  breadcrumbs: Array<{ id: string; name: string }>;
  totalFiles: number;
  storage: StorageBreakdown;
}> {
  const db = getDbClient();
  const view = query.view ?? 'all';
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  const offset = Math.max(0, query.offset ?? 0);

  // Build folder breadcrumbs if inside a folder
  const breadcrumbs: Array<{ id: string; name: string }> = [];
  if (query.folderId) {
    let cursor: string | null = query.folderId;
    const guard = new Set<string>();
    while (cursor && !guard.has(cursor)) {
      guard.add(cursor);
      const row: { id: string; name: string; parent_id: string | null } | null =
        await db.queryOne<{ id: string; name: string; parent_id: string | null }>(
          'SELECT id, name, parent_id FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
          [cursor, query.userId],
        );
      if (!row) break;
      breadcrumbs.unshift({ id: row.id, name: row.name });
      cursor = row.parent_id;
    }
  }

  // List folders
  let folderRows: RawFolderRow[] = [];
  if (view === 'trash') {
    folderRows = await db.query<RawFolderRow>(
      'SELECT * FROM folders WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY updated_at DESC',
      [query.userId],
    );
  } else if (view === 'favorites') {
    folderRows = await db.query<RawFolderRow>(
      'SELECT * FROM folders WHERE user_id = ? AND is_favorite = 1 AND deleted_at IS NULL ORDER BY name ASC',
      [query.userId],
    );
  } else if (view === 'all' && !query.search && !query.category && !query.extension) {
    folderRows = query.folderId
      ? await db.query<RawFolderRow>(
          'SELECT * FROM folders WHERE user_id = ? AND parent_id = ? AND deleted_at IS NULL ORDER BY name ASC',
          [query.userId, query.folderId],
        )
      : await db.query<RawFolderRow>(
          'SELECT * FROM folders WHERE user_id = ? AND parent_id IS NULL AND deleted_at IS NULL ORDER BY name ASC',
          [query.userId],
        );
  }

  // Build file query filters
  const whereParts = ['f.user_id = ?'];
  const params: unknown[] = [query.userId];

  if (view === 'trash') {
    whereParts.push('f.deleted_at IS NOT NULL');
  } else {
    whereParts.push('f.deleted_at IS NULL');
  }

  if (view === 'favorites') {
    whereParts.push('f.is_favorite = 1');
  } else if (view === 'documents') {
    whereParts.push("f.extension IN ('pdf','docx','xlsx','pptx','txt','csv')");
  } else if (view === 'all' && !query.search && !query.category && !query.extension) {
    if (query.folderId) {
      whereParts.push('f.folder_id = ?');
      params.push(query.folderId);
    } else {
      whereParts.push('f.folder_id IS NULL');
    }
  } else if (query.folderId && view === 'all') {
    whereParts.push('f.folder_id = ?');
    params.push(query.folderId);
  }

  if (query.category) {
    whereParts.push('f.category = ?');
    params.push(query.category);
  }

  if (query.extension) {
    whereParts.push('f.extension = ?');
    params.push(query.extension.toLowerCase());
  }

  if (query.search?.trim()) {
    const pattern = `%${query.search.trim().toLowerCase()}%`;
    whereParts.push(
      `(LOWER(f.name) LIKE ? OR LOWER(COALESCE(f.description, '')) LIKE ? OR LOWER(f.category) LIKE ? OR EXISTS (
        SELECT 1 FROM file_tags ft JOIN tags t ON t.id = ft.tag_id
        WHERE ft.file_id = f.id AND LOWER(t.name) LIKE ?
      ))`,
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  const whereSql = whereParts.join(' AND ');
  const sortMap: Record<NonNullable<DriveListQuery['sortBy']>, string> = {
    name: 'f.name',
    size: 'f.size_bytes',
    type: 'f.extension',
    updated: 'f.updated_at',
  };
  const sortCol = sortMap[query.sortBy ?? 'updated'] ?? 'f.updated_at';
  const sortDir = (query.sortDir ?? (query.sortBy === 'name' ? 'asc' : 'desc')) === 'asc' ? 'ASC' : 'DESC';

  const countRow = await db.queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total FROM files f WHERE ${whereSql}`,
    params,
  );

  const fileRows = await db.query<RawFileRow>(
    `SELECT f.* FROM files f WHERE ${whereSql} ORDER BY ${sortCol} ${sortDir} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  const files = fileRows.map(mapFileRow);

  // Attach tags for returned files
  if (files.length > 0) {
    const placeholders = files.map(() => '?').join(',');
    const tagRows = await db.query<{
      file_id: string;
      id: string;
      user_id: string;
      name: string;
      color: string | null;
      created_at: string;
    }>(
      `SELECT ft.file_id, t.*
       FROM file_tags ft
       JOIN tags t ON t.id = ft.tag_id
       WHERE ft.file_id IN (${placeholders})`,
      files.map((f) => f.id),
    );
    const byFile = new Map<string, TagRecord[]>();
    for (const row of tagRows) {
      const list = byFile.get(row.file_id) ?? [];
      list.push({
        id: row.id,
        userId: row.user_id,
        name: row.name,
        color: row.color,
        createdAt: row.created_at,
      });
      byFile.set(row.file_id, list);
    }
    for (const file of files) {
      file.tags = byFile.get(file.id) ?? [];
    }
  }

  const storage = await getStorageBreakdown(query.userId);

  return {
    folders: folderRows.map(mapFolderRow),
    files,
    breadcrumbs,
    totalFiles: Number(countRow?.total ?? 0),
    storage,
  };
}

export async function createFolder(params: {
  userId: string;
  parentId?: string | null;
  name: string;
  category?: string;
  color?: string | null;
}): Promise<FolderRecord> {
  const db = getDbClient();
  const trimmed = params.name.trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    throw new HttpError(400, 'INVALID_FOLDER_NAME', 'Folder name is invalid.');
  }

  if (params.parentId) {
    const parent = await db.queryOne<{ id: string }>(
      'SELECT id FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [params.parentId, params.userId],
    );
    if (!parent) {
      throw new HttpError(404, 'PARENT_FOLDER_NOT_FOUND', 'Parent folder does not exist.');
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const slug = slugify(trimmed) || id.slice(0, 8);

  await db.execute(
    `INSERT INTO folders (id, user_id, parent_id, name, slug, category, color, is_favorite, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      id,
      params.userId,
      params.parentId ?? null,
      trimmed,
      slug,
      params.category ?? 'Other',
      params.color ?? null,
      now,
      now,
    ],
  );

  await recordAuditEvent({
    userId: params.userId,
    action: 'drive.folder_created',
    targetType: 'folder',
    targetId: id,
    status: 'succeeded',
    metadata: { name: trimmed, parentId: params.parentId ?? null },
  });

  const created = await db.queryOne<RawFolderRow>('SELECT * FROM folders WHERE id = ?', [id]);
  if (!created) throw new HttpError(500, 'FOLDER_CREATE_FAILED', 'Folder creation failed.');
  return mapFolderRow(created);
}

export async function updateFolder(params: {
  userId: string;
  folderId: string;
  name?: string;
  parentId?: string | null;
  category?: string;
  isFavorite?: boolean;
  trash?: boolean;
  restore?: boolean;
}): Promise<FolderRecord> {
  const db = getDbClient();
  const existing = await db.queryOne<RawFolderRow>(
    'SELECT * FROM folders WHERE id = ? AND user_id = ?',
    [params.folderId, params.userId],
  );
  if (!existing) {
    throw new HttpError(404, 'FOLDER_NOT_FOUND', 'Folder not found.');
  }

  if (params.parentId !== undefined && params.parentId !== null) {
    if (params.parentId === params.folderId) {
      throw new HttpError(400, 'INVALID_FOLDER_MOVE', 'Cannot move a folder inside itself.');
    }
    // Prevent cycle by walking up ancestors of target parentId
    let cursor: string | null = params.parentId;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      if (cursor === params.folderId) {
        throw new HttpError(400, 'INVALID_FOLDER_MOVE', 'Cannot move a folder into its own descendant.');
      }
      const ancestor: { parent_id: string | null } | null = await db.queryOne<{
        parent_id: string | null;
      }>(
        'SELECT parent_id FROM folders WHERE id = ? AND user_id = ?',
        [cursor, params.userId],
      );
      if (!ancestor) {
        throw new HttpError(404, 'PARENT_FOLDER_NOT_FOUND', 'Target parent folder not found.');
      }
      cursor = ancestor.parent_id;
    }
  }

  const now = new Date().toISOString();
  const nextName = params.name ? params.name.trim() : existing.name;
  const nextParentId = params.parentId !== undefined ? params.parentId : existing.parent_id;
  const nextCategory = params.category ?? existing.category;
  const nextFav =
    params.isFavorite !== undefined ? (params.isFavorite ? 1 : 0) : existing.is_favorite;
  const nextDeletedAt = params.trash ? now : params.restore ? null : existing.deleted_at;

  await db.execute(
    `UPDATE folders
     SET name = ?, slug = ?, parent_id = ?, category = ?, is_favorite = ?, deleted_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      nextName,
      slugify(nextName) || existing.slug,
      nextParentId,
      nextCategory,
      nextFav,
      nextDeletedAt,
      now,
      params.folderId,
      params.userId,
    ],
  );

  const updated = await db.queryOne<RawFolderRow>('SELECT * FROM folders WHERE id = ?', [
    params.folderId,
  ]);
  return mapFolderRow(updated!);
}

export async function getFileDetails(
  userId: string,
  fileId: string,
): Promise<{
  file: FileRecord;
  versions: FileVersionRecord[];
  activity: AuditLogRecord[];
}> {
  const db = getDbClient();
  const row = await db.queryOne<RawFileRow>('SELECT * FROM files WHERE id = ? AND user_id = ?', [
    fileId,
    userId,
  ]);
  if (!row) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
  }

  const tagRows = await db.query<{
    id: string;
    user_id: string;
    name: string;
    color: string | null;
    created_at: string;
  }>(
    `SELECT t.* FROM file_tags ft JOIN tags t ON t.id = ft.tag_id WHERE ft.file_id = ?`,
    [fileId],
  );

  const versionRows = await db.query<{
    id: string;
    file_id: string;
    user_id: string;
    version_number: number;
    object_key: string;
    bucket: string;
    size_bytes: number;
    checksum_sha256: string;
    mime_type: string;
    notes: string | null;
    created_at: string;
  }>('SELECT * FROM file_versions WHERE file_id = ? AND user_id = ? ORDER BY version_number DESC', [
    fileId,
    userId,
  ]);

  const auditRows = await db.query<{
    id: string;
    user_id: string | null;
    operation_id: string;
    action: string;
    target_type: string;
    target_id: string | null;
    status: AuditLogRecord['status'];
    ip_hash: string | null;
    user_agent_summary: string | null;
    error_summary: string | null;
    metadata_json: string;
    created_at: string;
  }>(
    `SELECT * FROM audit_logs WHERE user_id = ? AND target_id = ? ORDER BY created_at DESC LIMIT 20`,
    [userId, fileId],
  );

  const file = mapFileRow(row);
  file.tags = tagRows.map((t) => ({
    id: t.id,
    userId: t.user_id,
    name: t.name,
    color: t.color,
    createdAt: t.created_at,
  }));

  return {
    file,
    versions: versionRows.map((v) => ({
      id: v.id,
      fileId: v.file_id,
      userId: v.user_id,
      versionNumber: Number(v.version_number),
      objectKey: v.object_key,
      bucket: v.bucket,
      sizeBytes: Number(v.size_bytes),
      checksumSha256: v.checksum_sha256,
      mimeType: v.mime_type,
      notes: v.notes,
      createdAt: v.created_at,
    })),
    activity: auditRows.map((a) => ({
      id: a.id,
      userId: a.user_id,
      operationId: a.operation_id,
      action: a.action,
      targetType: a.target_type,
      targetId: a.target_id,
      status: a.status,
      ipHash: a.ip_hash,
      userAgentSummary: a.user_agent_summary,
      errorSummary: a.error_summary,
      metadata: (() => {
        try {
          return JSON.parse(a.metadata_json) as Record<string, unknown>;
        } catch {
          return {};
        }
      })(),
      createdAt: a.created_at,
    })),
  };
}

export async function updateFileMetadata(params: {
  userId: string;
  fileId: string;
  name?: string;
  folderId?: string | null;
  category?: string;
  description?: string | null;
  isFavorite?: boolean;
  tags?: string[];
}): Promise<FileRecord> {
  const db = getDbClient();
  const existing = await db.queryOne<RawFileRow>(
    'SELECT * FROM files WHERE id = ? AND user_id = ?',
    [params.fileId, params.userId],
  );
  if (!existing) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
  }

  if (params.folderId) {
    const folder = await db.queryOne<{ id: string }>(
      'SELECT id FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [params.folderId, params.userId],
    );
    if (!folder) {
      throw new HttpError(404, 'FOLDER_NOT_FOUND', 'Target folder not found.');
    }
  }

  let nextName = existing.name;
  if (params.name !== undefined) {
    const clean = params.name.trim();
    if (!clean || clean.includes('/') || clean.includes('\\') || clean.includes('..')) {
      throw new HttpError(400, 'INVALID_FILENAME', 'Invalid file name.');
    }
    nextName = clean;
  }

  const now = new Date().toISOString();
  const nextFolderId = params.folderId !== undefined ? params.folderId : existing.folder_id;
  const nextCategory = params.category ?? existing.category;
  const nextDescription =
    params.description !== undefined ? params.description : existing.description;
  const nextFav =
    params.isFavorite !== undefined ? (params.isFavorite ? 1 : 0) : existing.is_favorite;

  await db.execute(
    `UPDATE files
     SET name = ?, folder_id = ?, category = ?, description = ?, is_favorite = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      nextName,
      nextFolderId,
      nextCategory,
      nextDescription,
      nextFav,
      now,
      params.fileId,
      params.userId,
    ],
  );

  if (params.isFavorite !== undefined) {
    if (params.isFavorite) {
      await db.execute(
        `INSERT OR IGNORE INTO favorites (id, user_id, entity_type, entity_id, created_at)
         VALUES (?, ?, 'file', ?, ?)`,
        [crypto.randomUUID(), params.userId, params.fileId, now],
      );
    } else {
      await db.execute(
        `DELETE FROM favorites WHERE user_id = ? AND entity_type = 'file' AND entity_id = ?`,
        [params.userId, params.fileId],
      );
    }
  }

  if (params.tags !== undefined) {
    await db.execute('DELETE FROM file_tags WHERE file_id = ?', [params.fileId]);
    const cleanTags = Array.from(
      new Set(params.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)),
    ).slice(0, 15);
    for (const tagName of cleanTags) {
      let tagRow = await db.queryOne<{ id: string }>(
        'SELECT id FROM tags WHERE user_id = ? AND name = ?',
        [params.userId, tagName],
      );
      if (!tagRow) {
        const tagId = crypto.randomUUID();
        await db.execute(
          'INSERT INTO tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, NULL, ?)',
          [tagId, params.userId, tagName, now],
        );
        tagRow = { id: tagId };
      }
      await db.execute(
        'INSERT OR IGNORE INTO file_tags (file_id, tag_id, created_at) VALUES (?, ?, ?)',
        [params.fileId, tagRow.id, now],
      );
    }
  }

  await recordAuditEvent({
    userId: params.userId,
    action: 'drive.file_updated',
    targetType: 'file',
    targetId: params.fileId,
    status: 'succeeded',
    metadata: { name: nextName, folderId: nextFolderId, category: nextCategory },
  });

  const detail = await getFileDetails(params.userId, params.fileId);
  return detail.file;
}

export async function copyFile(
  params: {
    userId: string;
    fileId: string;
    targetFolderId?: string | null;
  },
  copyObjectFn: typeof copyR2Object = copyR2Object,
  deleteObjectFn: typeof deleteR2Object = deleteR2Object,
): Promise<FileRecord> {
  const db = getDbClient();
  const source = await db.queryOne<RawFileRow>(
    'SELECT * FROM files WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [params.fileId, params.userId],
  );
  if (!source) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'Source file not found.');
  }

  await assertQuotaAvailable(params.userId, Number(source.size_bytes));

  const newFileId = crypto.randomUUID();
  const newVersionId = crypto.randomUUID();
  const safeName = source.name.replace(/[/\\]/g, '_');
  const newObjectKey = `vault/${params.userId}/${newFileId}/v1/${newVersionId}-${safeName}`;
  const destFolder = params.targetFolderId !== undefined ? params.targetFolderId : source.folder_id;

  const env = parseEnv();
  if (copyObjectFn !== copyR2Object || isR2PrivateConfigured(env)) {
    await copyObjectFn({
      sourceRole: 'private',
      sourceKey: source.object_key,
      destRole: 'private',
      destKey: newObjectKey,
      contentType: source.detected_mime,
    });
  }

  const now = new Date().toISOString();
  const dotIdx = source.name.lastIndexOf('.');
  const copyName =
    dotIdx > 0
      ? `${source.name.slice(0, dotIdx)} (Copy)${source.name.slice(dotIdx)}`
      : `${source.name} (Copy)`;

  try {
    await db.batch([
      {
        sql: `INSERT INTO files (
          id, user_id, folder_id, name, original_name, mime_type, detected_mime,
          extension, size_bytes, checksum_sha256, bucket, object_key, current_version_id,
          category, description, is_favorite, is_published, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
        params: [
          newFileId,
          params.userId,
          destFolder,
          copyName,
          source.original_name,
          source.mime_type,
          source.detected_mime,
          source.extension,
          source.size_bytes,
          source.checksum_sha256,
          source.bucket,
          newObjectKey,
          newVersionId,
          source.category,
          source.description,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO file_versions (
          id, file_id, user_id, version_number, object_key, bucket,
          size_bytes, checksum_sha256, mime_type, notes, created_at
        ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          newVersionId,
          newFileId,
          params.userId,
          newObjectKey,
          source.bucket,
          source.size_bytes,
          source.checksum_sha256,
          source.detected_mime,
          `Copied from ${source.name}`,
          now,
        ],
      },
    ]);
  } catch (err) {
    if (deleteObjectFn !== deleteR2Object || isR2PrivateConfigured(env)) {
      await deleteObjectFn('private', newObjectKey).catch(() => undefined);
    }
    throw err;
  }

  await recordAuditEvent({
    userId: params.userId,
    action: 'drive.file_copied',
    targetType: 'file',
    targetId: newFileId,
    status: 'succeeded',
    metadata: { sourceFileId: params.fileId },
  });

  const copied = await db.queryOne<RawFileRow>('SELECT * FROM files WHERE id = ?', [newFileId]);
  return mapFileRow(copied!);
}

export async function trashFile(userId: string, fileId: string): Promise<void> {
  const db = getDbClient();
  const now = new Date().toISOString();
  const res = await db.execute(
    'UPDATE files SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [now, now, fileId, userId],
  );
  if (res.changes === 0) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found or already trashed.');
  }
  await recordAuditEvent({
    userId,
    action: 'drive.file_trashed',
    targetType: 'file',
    targetId: fileId,
    status: 'succeeded',
  });
}

export async function restoreFile(userId: string, fileId: string): Promise<void> {
  const db = getDbClient();
  const now = new Date().toISOString();
  const res = await db.execute(
    'UPDATE files SET deleted_at = NULL, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL',
    [now, fileId, userId],
  );
  if (res.changes === 0) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'Trashed file not found.');
  }
  await recordAuditEvent({
    userId,
    action: 'drive.file_restored',
    targetType: 'file',
    targetId: fileId,
    status: 'succeeded',
  });
}

export async function permanentlyDeleteFile(
  userId: string,
  fileId: string,
  deleteObjectFn: typeof deleteR2Object = deleteR2Object,
): Promise<void> {
  const db = getDbClient();
  const file = await db.queryOne<RawFileRow>('SELECT * FROM files WHERE id = ? AND user_id = ?', [
    fileId,
    userId,
  ]);
  if (!file) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
  }

  const versions = await db.query<{ object_key: string }>(
    'SELECT object_key FROM file_versions WHERE file_id = ? AND user_id = ?',
    [fileId, userId],
  );

  const keysToDelete = Array.from(new Set([file.object_key, ...versions.map((v) => v.object_key)]));

  const env = parseEnv();
  if (deleteObjectFn !== deleteR2Object || isR2PrivateConfigured(env)) {
    for (const key of keysToDelete) {
      await deleteObjectFn('private', key);
    }
  }

  await db.execute('DELETE FROM files WHERE id = ? AND user_id = ?', [fileId, userId]);

  await recordAuditEvent({
    userId,
    action: 'drive.file_permanently_deleted',
    targetType: 'file',
    targetId: fileId,
    status: 'succeeded',
    metadata: { deletedKeyCount: keysToDelete.length, filename: file.name },
  });
}

export async function issueFileAccessUrl(params: {
  userId: string;
  fileId: string;
  versionId?: string;
  mode: 'preview' | 'download';
}): Promise<{ url: string; expiresAt: string; filename: string; mimeType: string }> {
  const env = parseEnv();
  if (!isR2PrivateConfigured(env)) {
    throw new HttpError(503, 'R2_UNCONFIGURED', 'Private R2 bucket is not configured.');
  }

  const db = getDbClient();
  const file = await db.queryOne<RawFileRow>('SELECT * FROM files WHERE id = ? AND user_id = ?', [
    params.fileId,
    params.userId,
  ]);
  if (!file) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
  }

  let targetKey = file.object_key;
  let targetMime = file.detected_mime;
  if (params.versionId) {
    const version = await db.queryOne<{ object_key: string; mime_type: string }>(
      'SELECT object_key, mime_type FROM file_versions WHERE id = ? AND file_id = ? AND user_id = ?',
      [params.versionId, params.fileId, params.userId],
    );
    if (!version) {
      throw new HttpError(404, 'VERSION_NOT_FOUND', 'File version not found.');
    }
    targetKey = version.object_key;
    targetMime = version.mime_type;
  }

  const inlineAllowed =
    params.mode === 'preview' && PREVIEWABLE_EXTENSIONS.has(file.extension.toLowerCase());

  if (params.mode === 'preview' && !inlineAllowed) {
    throw new HttpError(
      400,
      'PREVIEW_UNSUPPORTED',
      `Preview is disabled for .${file.extension} files; download the file instead.`,
    );
  }

  const signed = await createPresignedDownloadUrl({
    role: 'private',
    key: targetKey,
    filename: file.name,
    inline: inlineAllowed,
    expiresInSeconds: PRESIGNED_DOWNLOAD_TTL_SECONDS,
  });

  await recordAuditEvent({
    userId: params.userId,
    action: params.mode === 'preview' ? 'drive.file_preview_issued' : 'drive.file_download_issued',
    targetType: 'file',
    targetId: params.fileId,
    status: 'succeeded',
    metadata: { versionId: params.versionId ?? file.current_version_id },
  });

  return {
    url: signed.downloadUrl,
    expiresAt: signed.expiresAt,
    filename: file.name,
    mimeType: targetMime,
  };
}
