import crypto from 'node:crypto';
import { isR2PrivateConfigured, isR2PublicConfigured, parseEnv } from '@/lib/env';
import { PUBLIC_RESUME_SIGNED_URL_TTL_SECONDS } from '@/lib/constants';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import {
  copyR2Object,
  createPresignedDownloadUrl,
  deleteR2Object,
} from '@/server/r2/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import type { ResumeRecord, ResumeVersionRecord } from '@/types/workspace';

interface RawResumeRow {
  id: string;
  user_id: string;
  title: string;
  variant: string;
  target_role: string | null;
  description: string | null;
  current_version_id: string | null;
  published_version_id: string | null;
  is_favorite: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawResumeVersionRow {
  id: string;
  resume_id: string;
  user_id: string;
  version_label: string;
  version_number: number;
  file_id: string;
  file_name?: string;
  file_size_bytes?: number;
  notes: string | null;
  is_published: number;
  published_at: string | null;
  created_at: string;
}

function mapResumeRow(row: RawResumeRow, versions: ResumeVersionRecord[]): ResumeRecord {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    variant: row.variant,
    targetRole: row.target_role,
    description: row.description,
    currentVersionId: row.current_version_id,
    publishedVersionId: row.published_version_id,
    isFavorite: Boolean(row.is_favorite),
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    versions,
  };
}

function mapResumeVersionRow(row: RawResumeVersionRow): ResumeVersionRecord {
  return {
    id: row.id,
    resumeId: row.resume_id,
    userId: row.user_id,
    versionLabel: row.version_label,
    versionNumber: Number(row.version_number),
    fileId: row.file_id,
    fileName: row.file_name,
    fileSizeBytes: row.file_size_bytes !== undefined ? Number(row.file_size_bytes) : undefined,
    notes: row.notes,
    isPublished: Boolean(row.is_published),
    publishedAt: row.published_at,
    createdAt: row.created_at,
  };
}

export async function listResumes(userId: string): Promise<ResumeRecord[]> {
  const db = getDbClient();
  const rows = await db.query<RawResumeRow>(
    'SELECT * FROM resumes WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC',
    [userId],
  );
  if (rows.length === 0) return [];

  const versionRows = await db.query<RawResumeVersionRow>(
    `SELECT rv.*, f.name AS file_name, f.size_bytes AS file_size_bytes
     FROM resume_versions rv
     JOIN files f ON f.id = rv.file_id
     WHERE rv.user_id = ?
     ORDER BY rv.version_number DESC`,
    [userId],
  );

  const versionsByResume = new Map<string, ResumeVersionRecord[]>();
  for (const v of versionRows) {
    const list = versionsByResume.get(v.resume_id) ?? [];
    list.push(mapResumeVersionRow(v));
    versionsByResume.set(v.resume_id, list);
  }

  return rows.map((r) => mapResumeRow(r, versionsByResume.get(r.id) ?? []));
}

export async function createResume(params: {
  userId: string;
  title: string;
  variant: string;
  targetRole?: string | null;
  description?: string | null;
  initialFileId?: string | null;
  versionLabel?: string;
  notes?: string | null;
}): Promise<ResumeRecord> {
  const db = getDbClient();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO resumes (
      id, user_id, title, variant, target_role, description,
      current_version_id, published_version_id, is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?)`,
    [
      id,
      params.userId,
      params.title.trim(),
      params.variant.trim(),
      params.targetRole?.trim() || null,
      params.description?.trim() || null,
      now,
      now,
    ],
  );

  if (params.initialFileId) {
    await addResumeVersion({
      userId: params.userId,
      resumeId: id,
      fileId: params.initialFileId,
      versionLabel: params.versionLabel ?? 'v1.0',
      notes: params.notes ?? 'Initial version',
    });
  }

  await recordAuditEvent({
    userId: params.userId,
    action: 'resume.created',
    targetType: 'resume',
    targetId: id,
    status: 'succeeded',
    metadata: { title: params.title, variant: params.variant },
  });

  const list = await listResumes(params.userId);
  return list.find((r) => r.id === id)!;
}

export async function addResumeVersion(params: {
  userId: string;
  resumeId: string;
  fileId: string;
  versionLabel: string;
  notes?: string | null;
}): Promise<ResumeVersionRecord> {
  const db = getDbClient();
  const resume = await db.queryOne<RawResumeRow>(
    'SELECT * FROM resumes WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [params.resumeId, params.userId],
  );
  if (!resume) {
    throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
  }

  const file = await db.queryOne<{ id: string; extension: string; name: string; size_bytes: number }>(
    'SELECT id, extension, name, size_bytes FROM files WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [params.fileId, params.userId],
  );
  if (!file) {
    throw new HttpError(404, 'FILE_NOT_FOUND', 'Selected resume file was not found in Drive.');
  }
  if (file.extension.toLowerCase() !== 'pdf') {
    throw new HttpError(400, 'RESUME_MUST_BE_PDF', 'Resume versions must be PDF files.');
  }

  const maxRow = await db.queryOne<{ max_ver: number | null }>(
    'SELECT MAX(version_number) AS max_ver FROM resume_versions WHERE resume_id = ?',
    [params.resumeId],
  );
  const nextVer = Number(maxRow?.max_ver ?? 0) + 1;
  const versionId = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.batch([
    {
      sql: `INSERT INTO resume_versions (
        id, resume_id, user_id, version_label, version_number, file_id, notes, is_published, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      params: [
        versionId,
        params.resumeId,
        params.userId,
        params.versionLabel.trim() || `v${nextVer}.0`,
        nextVer,
        params.fileId,
        params.notes?.trim() || null,
        now,
      ],
    },
    {
      sql: 'UPDATE resumes SET current_version_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      params: [versionId, now, params.resumeId, params.userId],
    },
  ]);

  await recordAuditEvent({
    userId: params.userId,
    action: 'resume.version_added',
    targetType: 'resume',
    targetId: params.resumeId,
    status: 'succeeded',
    metadata: { versionId, versionNumber: nextVer, fileId: params.fileId },
  });

  return {
    id: versionId,
    resumeId: params.resumeId,
    userId: params.userId,
    versionLabel: params.versionLabel.trim() || `v${nextVer}.0`,
    versionNumber: nextVer,
    fileId: params.fileId,
    fileName: file.name,
    fileSizeBytes: Number(file.size_bytes),
    notes: params.notes?.trim() || null,
    isPublished: false,
    publishedAt: null,
    createdAt: now,
  };
}

export async function setCurrentResumeVersion(params: {
  userId: string;
  resumeId: string;
  versionId: string;
}): Promise<void> {
  const db = getDbClient();
  const ver = await db.queryOne<{ id: string }>(
    'SELECT id FROM resume_versions WHERE id = ? AND resume_id = ? AND user_id = ?',
    [params.versionId, params.resumeId, params.userId],
  );
  if (!ver) {
    throw new HttpError(404, 'RESUME_VERSION_NOT_FOUND', 'Resume version not found.');
  }

  const now = new Date().toISOString();
  await db.execute(
    'UPDATE resumes SET current_version_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    [params.versionId, now, params.resumeId, params.userId],
  );

  await recordAuditEvent({
    userId: params.userId,
    action: 'resume.version_restored_current',
    targetType: 'resume',
    targetId: params.resumeId,
    status: 'succeeded',
    metadata: { versionId: params.versionId },
  });
}

export interface ResumePublicationAdapter {
  copyR2Object: typeof copyR2Object;
  deleteR2Object: typeof deleteR2Object;
  createPresignedDownloadUrl: typeof createPresignedDownloadUrl;
}

const defaultPubAdapter: ResumePublicationAdapter = {
  copyR2Object,
  deleteR2Object,
  createPresignedDownloadUrl,
};

export async function publishResumeVersion(
  params: {
    userId: string;
    resumeId: string;
    versionId: string;
    authTime: number;
  },
  adapter: ResumePublicationAdapter = defaultPubAdapter,
): Promise<{ publicEndpoint: string; publishedAt: string; publicObjectKey: string }> {
  const env = parseEnv();
  if (
    adapter === defaultPubAdapter &&
    (!isR2PrivateConfigured(env) || !isR2PublicConfigured(env))
  ) {
    throw new HttpError(
      503,
      'R2_PUBLICATION_UNCONFIGURED',
      'Both private and publication R2 buckets must be configured to publish a resume.',
    );
  }

  const db = getDbClient();
  const version = await db.queryOne<{
    id: string;
    resume_id: string;
    version_label: string;
    version_number: number;
    file_id: string;
    object_key: string;
    size_bytes: number;
    detected_mime: string;
    resume_title: string;
  }>(
    `SELECT rv.id, rv.resume_id, rv.version_label, rv.version_number, rv.file_id,
            f.object_key, f.size_bytes, f.detected_mime, r.title AS resume_title
     FROM resume_versions rv
     JOIN resumes r ON r.id = rv.resume_id
     JOIN files f ON f.id = rv.file_id
     WHERE rv.id = ? AND rv.resume_id = ? AND rv.user_id = ? AND r.deleted_at IS NULL`,
    [params.versionId, params.resumeId, params.userId],
  );

  if (!version) {
    throw new HttpError(404, 'RESUME_VERSION_NOT_FOUND', 'Resume version or PDF file not found.');
  }

  const previousPub = await db.queryOne<{ id: string; object_key: string }>(
    `SELECT id, object_key FROM publications WHERE resource_type = 'resume' AND public_slug = 'resume' AND is_active = 1`,
  );

  // Immutable public object key prevents stale CDN caching while pointer updates atomically
  const publicObjectKey = `published/resume/${params.resumeId}/${params.versionId}-${Date.now()}.pdf`;
  const publicBucket = env.R2_PUBLIC_BUCKET ?? 'bhargav-public';

  await adapter.copyR2Object({
    sourceRole: 'private',
    sourceKey: version.object_key,
    destRole: 'public',
    destKey: publicObjectKey,
    contentType: 'application/pdf',
  });

  const now = new Date().toISOString();
  const authTimeIso = new Date(params.authTime * 1000).toISOString();

  try {
    await db.batch([
      {
        sql: 'UPDATE resume_versions SET is_published = 0 WHERE user_id = ?',
        params: [params.userId],
      },
      {
        sql: 'UPDATE resumes SET published_version_id = NULL, updated_at = ? WHERE user_id = ?',
        params: [now, params.userId],
      },
      {
        sql: 'UPDATE resume_versions SET is_published = 1, published_at = ? WHERE id = ? AND user_id = ?',
        params: [now, params.versionId, params.userId],
      },
      {
        sql: 'UPDATE resumes SET published_version_id = ?, current_version_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        params: [params.versionId, params.versionId, now, params.resumeId, params.userId],
      },
      {
        sql: `UPDATE publications SET is_active = 0, unpublished_at = ?, updated_at = ? WHERE resource_type = 'resume' AND public_slug = 'resume' AND is_active = 1`,
        params: [now, now],
      },
      {
        sql: `INSERT INTO publications (
          id, user_id, resource_type, resource_id, public_slug, bucket, object_key,
          size_bytes, is_active, published_by_auth_time, published_at, metadata_json, created_at, updated_at
        ) VALUES (?, ?, 'resume', ?, 'resume', ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        params: [
          crypto.randomUUID(),
          params.userId,
          params.versionId,
          publicBucket,
          publicObjectKey,
          version.size_bytes,
          authTimeIso,
          now,
          JSON.stringify({
            resumeId: params.resumeId,
            resumeTitle: version.resume_title,
            versionLabel: version.version_label,
            versionNumber: version.version_number,
          }),
          now,
          now,
        ],
      },
    ]);
  } catch (err) {
    await adapter.deleteR2Object('public', publicObjectKey).catch(() => undefined);
    throw err;
  }

  if (previousPub?.object_key) {
    await adapter.deleteR2Object('public', previousPub.object_key).catch(() => undefined);
  }

  await recordAuditEvent({
    userId: params.userId,
    action: 'resume.published',
    targetType: 'resume_version',
    targetId: params.versionId,
    status: 'succeeded',
    metadata: { resumeId: params.resumeId, versionLabel: version.version_label },
  });

  return {
    publicEndpoint: '/api/public/resume',
    publishedAt: now,
    publicObjectKey,
  };
}

export async function unpublishResume(
  userId: string,
  adapter: ResumePublicationAdapter = defaultPubAdapter,
): Promise<void> {
  const db = getDbClient();
  const activePubs = await db.query<{ id: string; object_key: string }>(
    `SELECT id, object_key FROM publications WHERE user_id = ? AND resource_type = 'resume' AND is_active = 1`,
    [userId],
  );

  const now = new Date().toISOString();
  await db.batch([
    {
      sql: 'UPDATE resume_versions SET is_published = 0 WHERE user_id = ?',
      params: [userId],
    },
    {
      sql: 'UPDATE resumes SET published_version_id = NULL, updated_at = ? WHERE user_id = ?',
      params: [now, userId],
    },
    {
      sql: `UPDATE publications SET is_active = 0, unpublished_at = ?, updated_at = ? WHERE user_id = ? AND resource_type = 'resume' AND is_active = 1`,
      params: [now, now, userId],
    },
  ]);

  const env = parseEnv();
  if (adapter !== defaultPubAdapter || isR2PublicConfigured(env)) {
    for (const pub of activePubs) {
      await adapter.deleteR2Object('public', pub.object_key).catch(() => undefined);
    }
  }

  await recordAuditEvent({
    userId,
    action: 'resume.unpublished',
    targetType: 'publication',
    targetId: 'resume',
    status: 'succeeded',
  });
}

export async function deleteResumeVersion(params: {
  userId: string;
  resumeId: string;
  versionId: string;
}): Promise<void> {
  const db = getDbClient();
  const ver = await db.queryOne<{ id: string; is_published: number }>(
    'SELECT id, is_published FROM resume_versions WHERE id = ? AND resume_id = ? AND user_id = ?',
    [params.versionId, params.resumeId, params.userId],
  );
  if (!ver) {
    throw new HttpError(404, 'RESUME_VERSION_NOT_FOUND', 'Resume version not found.');
  }
  if (ver.is_published) {
    throw new HttpError(
      409,
      'CANNOT_DELETE_PUBLISHED_VERSION',
      'Unpublish this resume version before deleting it.',
    );
  }

  await db.execute('DELETE FROM resume_versions WHERE id = ? AND user_id = ?', [
    params.versionId,
    params.userId,
  ]);
  await db.execute(
    `UPDATE resumes SET current_version_id = (
       SELECT id FROM resume_versions WHERE resume_id = ? ORDER BY version_number DESC LIMIT 1
     ), updated_at = ? WHERE id = ? AND current_version_id = ?`,
    [params.resumeId, new Date().toISOString(), params.resumeId, params.versionId],
  );
}

export async function resolvePublicResumeSignedUrl(
  adapter: ResumePublicationAdapter = defaultPubAdapter,
): Promise<{ downloadUrl: string; expiresAt: string; publishedAt: string } | null> {
  if (!isDatabaseAvailable()) return null;
  const env = parseEnv();
  if (adapter === defaultPubAdapter && !isR2PublicConfigured(env)) {
    return null;
  }

  const db = getDbClient();
  const pub = await db.queryOne<{ object_key: string; published_at: string }>(
    `SELECT object_key, published_at FROM publications
     WHERE resource_type = 'resume' AND public_slug = 'resume' AND is_active = 1
     ORDER BY published_at DESC LIMIT 1`,
  );

  if (!pub) return null;

  const signed = await adapter.createPresignedDownloadUrl({
    role: 'public',
    key: pub.object_key,
    filename: 'Katakam-Bhargav-Resume.pdf',
    inline: true,
    expiresInSeconds: PUBLIC_RESUME_SIGNED_URL_TTL_SECONDS,
  });

  return {
    downloadUrl: signed.downloadUrl,
    expiresAt: signed.expiresAt,
    publishedAt: pub.published_at,
  };
}
