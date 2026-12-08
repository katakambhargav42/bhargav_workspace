import crypto from 'node:crypto';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { PRESIGNED_UPLOAD_TTL_SECONDS } from '@/lib/constants';
import { getDbClient } from '@/server/db/client';
import {
  computeR2ObjectSha256,
  copyR2Object,
  createPresignedUploadUrl,
  deleteR2Object,
  headR2Object,
  readR2ObjectPrefix,
} from '@/server/r2/client';
import {
  buildValidatedObjectKeys,
  inspectFileMagicBytes,
  validateDeclaredUpload,
} from '@/server/r2/validation';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import { assertQuotaAvailable } from '@/server/storage/quota';
import type { FileRecord, UploadSessionRecord } from '@/types/workspace';

export interface R2StorageAdapter {
  createPresignedUploadUrl: typeof createPresignedUploadUrl;
  headR2Object: typeof headR2Object;
  readR2ObjectPrefix: typeof readR2ObjectPrefix;
  computeR2ObjectSha256: typeof computeR2ObjectSha256;
  copyR2Object: typeof copyR2Object;
  deleteR2Object: typeof deleteR2Object;
}

const defaultAdapter: R2StorageAdapter = {
  createPresignedUploadUrl,
  headR2Object,
  readR2ObjectPrefix,
  computeR2ObjectSha256,
  copyR2Object,
  deleteR2Object,
};

export interface InitiateUploadInput {
  userId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  folderId?: string | null;
  category?: string;
  replaceFileId?: string | null;
  idempotencyKey?: string;
}

export async function initiateDirectUpload(
  input: InitiateUploadInput,
  adapter: R2StorageAdapter = defaultAdapter,
): Promise<{
  uploadSessionId: string;
  uploadUrl: string;
  stagingKey: string;
  expiresAt: string;
  requiredHeaders: Record<string, string>;
}> {
  const env = parseEnv();
  if (adapter === defaultAdapter && !isR2PrivateConfigured(env)) {
    throw new HttpError(
      503,
      'R2_UNCONFIGURED',
      'Private R2 storage is not configured. Add R2_ACCOUNT_ID and R2_PRIVATE_* credentials.',
    );
  }

  const db = getDbClient();
  const quota = await assertQuotaAvailable(input.userId, input.sizeBytes);

  const validated = validateDeclaredUpload({
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    maxUploadBytes: quota.maxUploadBytes,
  });

  if (!validated.ok) {
    throw new HttpError(400, 'INVALID_UPLOAD_REQUEST', validated.reason);
  }

  if (input.folderId) {
    const folder = await db.queryOne<{ id: string }>(
      'SELECT id FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [input.folderId, input.userId],
    );
    if (!folder) {
      throw new HttpError(404, 'FOLDER_NOT_FOUND', 'Target folder does not exist.');
    }
  }

  let nextVersionNumber = 1;
  let targetFileId: string = crypto.randomUUID();
  if (input.replaceFileId) {
    const existingFile = await db.queryOne<{ id: string; user_id: string }>(
      'SELECT id, user_id FROM files WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [input.replaceFileId, input.userId],
    );
    if (!existingFile) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'File to replace was not found.');
    }
    targetFileId = existingFile.id;
    const maxVer = await db.queryOne<{ max_ver: number | null }>(
      'SELECT MAX(version_number) AS max_ver FROM file_versions WHERE file_id = ?',
      [existingFile.id],
    );
    nextVersionNumber = Number(maxVer?.max_ver ?? 1) + 1;
  }

  if (input.idempotencyKey) {
    const existingSession = await db.queryOne<{
      id: string;
      staging_key: string;
      declared_mime: string;
      declared_size_bytes: number;
      status: string;
      expires_at: string;
    }>(
      'SELECT id, staging_key, declared_mime, declared_size_bytes, status, expires_at FROM upload_sessions WHERE idempotency_key = ? AND user_id = ?',
      [input.idempotencyKey, input.userId],
    );
    if (existingSession && existingSession.status === 'pending' && existingSession.expires_at > new Date().toISOString()) {
      const presigned = await adapter.createPresignedUploadUrl({
        role: 'private',
        key: existingSession.staging_key,
        contentType: existingSession.declared_mime,
        contentLength: existingSession.declared_size_bytes,
        expiresInSeconds: PRESIGNED_UPLOAD_TTL_SECONDS,
      });
      return {
        uploadSessionId: existingSession.id,
        uploadUrl: presigned.uploadUrl,
        stagingKey: existingSession.staging_key,
        expiresAt: presigned.expiresAt,
        requiredHeaders: { 'Content-Type': existingSession.declared_mime },
      };
    }
  }

  const uploadSessionId = crypto.randomUUID();
  const { stagingKey, finalKey } = buildValidatedObjectKeys({
    userId: input.userId,
    uploadId: uploadSessionId,
    fileId: targetFileId,
    versionNumber: nextVersionNumber,
    normalizedFilename: validated.normalizedFilename,
  });

  const presigned = await adapter.createPresignedUploadUrl({
    role: 'private',
    key: stagingKey,
    contentType: validated.canonicalMime,
    contentLength: input.sizeBytes,
    expiresInSeconds: PRESIGNED_UPLOAD_TTL_SECONDS,
  });

  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO upload_sessions (
      id, user_id, target_file_id, folder_id, requested_filename, normalized_filename,
      declared_mime, declared_size_bytes, bucket, staging_key, final_key, status,
      category, replace_file_id, idempotency_key, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`,
    [
      uploadSessionId,
      input.userId,
      targetFileId,
      input.folderId ?? null,
      input.filename,
      validated.normalizedFilename,
      validated.canonicalMime,
      input.sizeBytes,
      presigned.bucketName,
      stagingKey,
      finalKey,
      input.category ?? 'Other',
      input.replaceFileId ?? null,
      input.idempotencyKey ?? null,
      presigned.expiresAt,
      now,
      now,
    ],
  );

  await recordAuditEvent({
    userId: input.userId,
    action: 'drive.upload_initiated',
    targetType: 'upload_session',
    targetId: uploadSessionId,
    status: 'requested',
    metadata: {
      filename: validated.normalizedFilename,
      sizeBytes: input.sizeBytes,
      category: input.category ?? 'Other',
    },
  });

  return {
    uploadSessionId,
    uploadUrl: presigned.uploadUrl,
    stagingKey,
    expiresAt: presigned.expiresAt,
    requiredHeaders: {
      'Content-Type': validated.canonicalMime,
    },
  };
}

export async function finalizeDirectUpload(
  params: {
    userId: string;
    uploadSessionId: string;
    notes?: string;
    description?: string;
  },
  adapter: R2StorageAdapter = defaultAdapter,
): Promise<FileRecord> {
  const db = getDbClient();
  const sessionRow = await db.queryOne<{
    id: string;
    user_id: string;
    target_file_id: string;
    folder_id: string | null;
    requested_filename: string;
    normalized_filename: string;
    declared_mime: string;
    declared_size_bytes: number;
    bucket: string;
    staging_key: string;
    final_key: string;
    status: UploadSessionRecord['status'];
    category: string;
    replace_file_id: string | null;
    expires_at: string;
  }>('SELECT * FROM upload_sessions WHERE id = ? AND user_id = ?', [
    params.uploadSessionId,
    params.userId,
  ]);

  if (!sessionRow) {
    throw new HttpError(404, 'UPLOAD_SESSION_NOT_FOUND', 'Upload session not found.');
  }

  // Idempotent return if already finalized
  if (sessionRow.status === 'finalized') {
    const existing = await db.queryOne<RawFileRow>(
      'SELECT * FROM files WHERE id = ? AND user_id = ?',
      [sessionRow.target_file_id, params.userId],
    );
    if (existing) return mapFileRow(existing);
  }

  if (sessionRow.status === 'abandoned' || sessionRow.status === 'failed') {
    throw new HttpError(409, 'UPLOAD_SESSION_CLOSED', `Upload session is already ${sessionRow.status}.`);
  }

  const now = new Date().toISOString();
  const env = parseEnv();

  const head = await adapter.headR2Object('private', sessionRow.staging_key);
  if (!head.exists) {
    await db.execute(
      `UPDATE upload_sessions SET status = 'failed', error_summary = ?, updated_at = ? WHERE id = ?`,
      ['Uploaded object missing from R2 staging prefix.', now, sessionRow.id],
    );
    throw new HttpError(400, 'STAGING_OBJECT_MISSING', 'File was not uploaded to staging storage.');
  }

  const userQuotaRow = await db.queryOne<{ max_upload_bytes: number }>(
    'SELECT max_upload_bytes FROM users WHERE id = ?',
    [params.userId],
  );
  const maxAllowed = userQuotaRow?.max_upload_bytes ?? env.MAX_UPLOAD_BYTES;

  if (head.contentLength <= 0 || head.contentLength > maxAllowed) {
    await adapter.deleteR2Object('private', sessionRow.staging_key).catch(() => undefined);
    await db.execute(
      `UPDATE upload_sessions SET status = 'failed', error_summary = ?, updated_at = ? WHERE id = ?`,
      [`Object size ${head.contentLength} violates limit.`, now, sessionRow.id],
    );
    throw new HttpError(400, 'INVALID_UPLOAD_SIZE', 'Stored file size violates upload limit.');
  }

  const extension = sessionRow.normalized_filename.split('.').pop()?.toLowerCase() as
    | Parameters<typeof inspectFileMagicBytes>[1]
    | undefined;
  if (!extension) {
    throw new HttpError(400, 'INVALID_EXTENSION', 'Missing file extension.');
  }

  const headerBytes = await adapter.readR2ObjectPrefix('private', sessionRow.staging_key, 8192);
  const signatureCheck = inspectFileMagicBytes(headerBytes, extension);

  if (!signatureCheck.valid) {
    await adapter.deleteR2Object('private', sessionRow.staging_key).catch(() => undefined);
    await db.execute(
      `UPDATE upload_sessions SET status = 'failed', error_summary = ?, updated_at = ? WHERE id = ?`,
      [signatureCheck.reason ?? 'Magic-byte validation failed.', now, sessionRow.id],
    );
    await recordAuditEvent({
      userId: params.userId,
      action: 'drive.upload_rejected',
      targetType: 'upload_session',
      targetId: sessionRow.id,
      status: 'rejected',
      error: signatureCheck.reason ?? 'Invalid file signature',
    });
    throw new HttpError(
      400,
      'INVALID_FILE_SIGNATURE',
      signatureCheck.reason ?? 'File content does not match its declared type.',
    );
  }

  const checksumSha256 = await adapter.computeR2ObjectSha256('private', sessionRow.staging_key);

  // Copy validated object into immutable final key that was never writable via upload URL
  await adapter.copyR2Object({
    sourceRole: 'private',
    sourceKey: sessionRow.staging_key,
    destRole: 'private',
    destKey: sessionRow.final_key,
    contentType: signatureCheck.detectedMime,
  });

  const versionId = crypto.randomUUID();
  const fileId = sessionRow.target_file_id;

  try {
    if (sessionRow.replace_file_id) {
      const maxVer = await db.queryOne<{ max_ver: number | null }>(
        'SELECT MAX(version_number) AS max_ver FROM file_versions WHERE file_id = ?',
        [fileId],
      );
      const nextVer = Number(maxVer?.max_ver ?? 1) + 1;

      await db.batch([
        {
          sql: `INSERT INTO file_versions (
            id, file_id, user_id, version_number, object_key, bucket,
            size_bytes, checksum_sha256, mime_type, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            versionId,
            fileId,
            params.userId,
            nextVer,
            sessionRow.final_key,
            sessionRow.bucket,
            head.contentLength,
            checksumSha256,
            signatureCheck.detectedMime,
            params.notes ?? null,
            now,
          ],
        },
        {
          sql: `UPDATE files
                SET object_key = ?, size_bytes = ?, checksum_sha256 = ?,
                    mime_type = ?, detected_mime = ?, current_version_id = ?, updated_at = ?
                WHERE id = ? AND user_id = ?`,
          params: [
            sessionRow.final_key,
            head.contentLength,
            checksumSha256,
            sessionRow.declared_mime,
            signatureCheck.detectedMime,
            versionId,
            now,
            fileId,
            params.userId,
          ],
        },
        {
          sql: `UPDATE upload_sessions SET status = 'finalized', finalized_at = ?, updated_at = ? WHERE id = ?`,
          params: [now, now, sessionRow.id],
        },
      ]);
    } else {
      // Handle duplicate filenames cleanly inside the same folder
      const resolvedName = await resolveUniqueFileName(
        params.userId,
        sessionRow.folder_id,
        sessionRow.normalized_filename,
      );

      await db.batch([
        {
          sql: `INSERT INTO files (
            id, user_id, folder_id, name, original_name, mime_type, detected_mime,
            extension, size_bytes, checksum_sha256, bucket, object_key, current_version_id,
            category, description, is_favorite, is_published, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
          params: [
            fileId,
            params.userId,
            sessionRow.folder_id,
            resolvedName,
            sessionRow.requested_filename,
            sessionRow.declared_mime,
            signatureCheck.detectedMime,
            extension,
            head.contentLength,
            checksumSha256,
            sessionRow.bucket,
            sessionRow.final_key,
            versionId,
            sessionRow.category,
            params.description ?? null,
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
            versionId,
            fileId,
            params.userId,
            sessionRow.final_key,
            sessionRow.bucket,
            head.contentLength,
            checksumSha256,
            signatureCheck.detectedMime,
            params.notes ?? 'Initial upload',
            now,
          ],
        },
        {
          sql: `UPDATE upload_sessions SET status = 'finalized', finalized_at = ?, updated_at = ? WHERE id = ?`,
          params: [now, now, sessionRow.id],
        },
      ]);
    }
  } catch (dbErr) {
    // Compensating rollback: remove final R2 object if D1 commit failed so storage never orphans
    await adapter.deleteR2Object('private', sessionRow.final_key).catch(() => undefined);
    await db
      .execute(
        `UPDATE upload_sessions SET status = 'failed', error_summary = ?, updated_at = ? WHERE id = ?`,
        ['Database persistence failed during finalization; rolled back R2 final object.', now, sessionRow.id],
      )
      .catch(() => undefined);
    throw dbErr;
  }

  // Clean up staging object after successful D1 commit
  await adapter.deleteR2Object('private', sessionRow.staging_key).catch(() => undefined);

  await recordAuditEvent({
    userId: params.userId,
    action: sessionRow.replace_file_id ? 'drive.file_replaced' : 'drive.file_uploaded',
    targetType: 'file',
    targetId: fileId,
    status: 'succeeded',
    metadata: {
      sizeBytes: head.contentLength,
      detectedMime: signatureCheck.detectedMime,
      checksumSha256,
    },
  });

  const saved = await db.queryOne<RawFileRow>('SELECT * FROM files WHERE id = ? AND user_id = ?', [
    fileId,
    params.userId,
  ]);
  if (!saved) {
    throw new HttpError(500, 'FINALIZATION_READBACK_FAILED', 'File finalized but could not be read.');
  }
  return mapFileRow(saved);
}

export async function abortUploadSession(
  userId: string,
  uploadSessionId: string,
  adapter: R2StorageAdapter = defaultAdapter,
): Promise<void> {
  const db = getDbClient();
  const row = await db.queryOne<{ id: string; staging_key: string; status: string }>(
    'SELECT id, staging_key, status FROM upload_sessions WHERE id = ? AND user_id = ?',
    [uploadSessionId, userId],
  );
  if (!row || row.status === 'finalized') return;

  await adapter.deleteR2Object('private', row.staging_key).catch(() => undefined);
  await db.execute(
    `UPDATE upload_sessions SET status = 'abandoned', updated_at = ? WHERE id = ?`,
    [new Date().toISOString(), row.id],
  );
}

export async function cleanupAbandonedStagingUploads(
  userId: string,
  adapter: R2StorageAdapter = defaultAdapter,
): Promise<{ cleanedCount: number }> {
  const db = getDbClient();
  const now = new Date().toISOString();
  const stale = await db.query<{ id: string; staging_key: string }>(
    `SELECT id, staging_key FROM upload_sessions
     WHERE user_id = ? AND status IN ('pending', 'uploaded') AND expires_at <= ?`,
    [userId, now],
  );

  let cleanedCount = 0;
  for (const item of stale) {
    await adapter.deleteR2Object('private', item.staging_key).catch(() => undefined);
    await db.execute(
      `UPDATE upload_sessions SET status = 'expired', updated_at = ? WHERE id = ?`,
      [now, item.id],
    );
    cleanedCount++;
  }

  return { cleanedCount };
}

async function resolveUniqueFileName(
  userId: string,
  folderId: string | null,
  desiredName: string,
): Promise<string> {
  const db = getDbClient();
  const rows = folderId
    ? await db.query<{ name: string }>(
        'SELECT name FROM files WHERE user_id = ? AND folder_id = ? AND deleted_at IS NULL',
        [userId, folderId],
      )
    : await db.query<{ name: string }>(
        'SELECT name FROM files WHERE user_id = ? AND folder_id IS NULL AND deleted_at IS NULL',
        [userId],
      );

  const existingNames = new Set(rows.map((r) => r.name.toLowerCase()));
  if (!existingNames.has(desiredName.toLowerCase())) {
    return desiredName;
  }

  const dotIdx = desiredName.lastIndexOf('.');
  const base = dotIdx > 0 ? desiredName.slice(0, dotIdx) : desiredName;
  const ext = dotIdx > 0 ? desiredName.slice(dotIdx) : '';

  for (let i = 1; i <= 999; i++) {
    const candidate = `${base} (${i})${ext}`;
    if (!existingNames.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${base}-${Date.now()}${ext}`;
}

export interface RawFileRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  original_name: string;
  mime_type: string;
  detected_mime: string;
  extension: string;
  size_bytes: number;
  checksum_sha256: string;
  bucket: string;
  object_key: string;
  current_version_id: string | null;
  category: string;
  description: string | null;
  is_favorite: number;
  is_published: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export function mapFileRow(row: RawFileRow): FileRecord {
  return {
    id: row.id,
    userId: row.user_id,
    folderId: row.folder_id,
    name: row.name,
    originalName: row.original_name,
    mimeType: row.mime_type,
    detectedMime: row.detected_mime,
    extension: row.extension,
    sizeBytes: Number(row.size_bytes),
    checksumSha256: row.checksum_sha256,
    bucket: row.bucket,
    objectKey: row.object_key,
    currentVersionId: row.current_version_id,
    category: row.category,
    description: row.description,
    isFavorite: Boolean(row.is_favorite),
    isPublished: Boolean(row.is_published),
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
