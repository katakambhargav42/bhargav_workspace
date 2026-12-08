import crypto from 'node:crypto';
import { getDbClient } from '@/server/db/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import type { CertificateRecord } from '@/types/workspace';

interface RawCertificateRow {
  id: string;
  user_id: string;
  title: string;
  category: string;
  issuing_organization: string;
  issue_date: string;
  expiration_date: string | null;
  credential_id: string | null;
  credential_url: string | null;
  file_id: string | null;
  file_name?: string | null;
  description: string | null;
  tags_json: string;
  is_favorite: number;
  is_published: number;
  published_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapCertificate(row: RawCertificateRow): CertificateRecord {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags_json) as string[];
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    category: row.category,
    issuingOrganization: row.issuing_organization,
    issueDate: row.issue_date,
    expirationDate: row.expiration_date,
    credentialId: row.credential_id,
    credentialUrl: row.credential_url,
    fileId: row.file_id,
    fileName: row.file_name ?? null,
    description: row.description,
    tags,
    isFavorite: Boolean(row.is_favorite),
    isPublished: Boolean(row.is_published),
    publishedAt: row.published_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listCertificates(params: {
  userId: string;
  category?: string;
  search?: string;
  favoritesOnly?: boolean;
  publishedOnly?: boolean;
}): Promise<CertificateRecord[]> {
  const db = getDbClient();
  const whereParts = ['c.user_id = ?', 'c.deleted_at IS NULL'];
  const sqlParams: unknown[] = [params.userId];

  if (params.category) {
    whereParts.push('c.category = ?');
    sqlParams.push(params.category);
  }
  if (params.favoritesOnly) {
    whereParts.push('c.is_favorite = 1');
  }
  if (params.publishedOnly) {
    whereParts.push('c.is_published = 1');
  }
  if (params.search?.trim()) {
    const pattern = `%${params.search.trim().toLowerCase()}%`;
    whereParts.push(
      `(LOWER(c.title) LIKE ? OR LOWER(c.issuing_organization) LIKE ? OR LOWER(COALESCE(c.credential_id, '')) LIKE ?)`,
    );
    sqlParams.push(pattern, pattern, pattern);
  }

  const rows = await db.query<RawCertificateRow>(
    `SELECT c.*, f.name AS file_name
     FROM certificates c
     LEFT JOIN files f ON f.id = c.file_id
     WHERE ${whereParts.join(' AND ')}
     ORDER BY c.issue_date DESC, c.updated_at DESC`,
    sqlParams,
  );
  return rows.map(mapCertificate);
}

export async function createCertificate(params: {
  userId: string;
  title: string;
  category: string;
  issuingOrganization: string;
  issueDate: string;
  expirationDate?: string | null;
  credentialId?: string | null;
  credentialUrl?: string | null;
  fileId?: string | null;
  description?: string | null;
  tags?: string[];
}): Promise<CertificateRecord> {
  const db = getDbClient();
  if (params.fileId) {
    const file = await db.queryOne<{ id: string }>(
      'SELECT id FROM files WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [params.fileId, params.userId],
    );
    if (!file) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'Associated drive file was not found.');
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const tags = Array.from(new Set((params.tags ?? []).map((t) => t.trim()).filter(Boolean)));

  // Certificates are strictly private by default; publishing requires deliberate action.
  await db.execute(
    `INSERT INTO certificates (
      id, user_id, title, category, issuing_organization, issue_date, expiration_date,
      credential_id, credential_url, file_id, description, tags_json,
      is_favorite, is_published, published_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?)`,
    [
      id,
      params.userId,
      params.title.trim(),
      params.category,
      params.issuingOrganization.trim(),
      params.issueDate,
      params.expirationDate || null,
      params.credentialId?.trim() || null,
      params.credentialUrl?.trim() || null,
      params.fileId || null,
      params.description?.trim() || null,
      JSON.stringify(tags),
      now,
      now,
    ],
  );

  await recordAuditEvent({
    userId: params.userId,
    action: 'certificate.created',
    targetType: 'certificate',
    targetId: id,
    status: 'succeeded',
    metadata: { title: params.title, category: params.category },
  });

  const created = await db.queryOne<RawCertificateRow>(
    'SELECT c.*, f.name AS file_name FROM certificates c LEFT JOIN files f ON f.id = c.file_id WHERE c.id = ?',
    [id],
  );
  return mapCertificate(created!);
}

export async function updateCertificate(params: {
  userId: string;
  certificateId: string;
  title?: string;
  category?: string;
  issuingOrganization?: string;
  issueDate?: string;
  expirationDate?: string | null;
  credentialId?: string | null;
  credentialUrl?: string | null;
  fileId?: string | null;
  description?: string | null;
  tags?: string[];
  isFavorite?: boolean;
}): Promise<CertificateRecord> {
  const db = getDbClient();
  const existing = await db.queryOne<RawCertificateRow>(
    'SELECT * FROM certificates WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [params.certificateId, params.userId],
  );
  if (!existing) {
    throw new HttpError(404, 'CERTIFICATE_NOT_FOUND', 'Certificate not found.');
  }

  const now = new Date().toISOString();
  await db.execute(
    `UPDATE certificates
     SET title = ?, category = ?, issuing_organization = ?, issue_date = ?, expiration_date = ?,
         credential_id = ?, credential_url = ?, file_id = ?, description = ?, tags_json = ?,
         is_favorite = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      params.title?.trim() ?? existing.title,
      params.category ?? existing.category,
      params.issuingOrganization?.trim() ?? existing.issuing_organization,
      params.issueDate ?? existing.issue_date,
      params.expirationDate !== undefined ? params.expirationDate : existing.expiration_date,
      params.credentialId !== undefined ? params.credentialId : existing.credential_id,
      params.credentialUrl !== undefined ? params.credentialUrl : existing.credential_url,
      params.fileId !== undefined ? params.fileId : existing.file_id,
      params.description !== undefined ? params.description : existing.description,
      params.tags !== undefined ? JSON.stringify(params.tags) : existing.tags_json,
      params.isFavorite !== undefined ? (params.isFavorite ? 1 : 0) : existing.is_favorite,
      now,
      params.certificateId,
      params.userId,
    ],
  );

  const updated = await db.queryOne<RawCertificateRow>(
    'SELECT c.*, f.name AS file_name FROM certificates c LEFT JOIN files f ON f.id = c.file_id WHERE c.id = ?',
    [params.certificateId],
  );
  return mapCertificate(updated!);
}

export async function setCertificatePublished(params: {
  userId: string;
  certificateId: string;
  publish: boolean;
}): Promise<CertificateRecord> {
  const db = getDbClient();
  const existing = await db.queryOne<RawCertificateRow>(
    'SELECT * FROM certificates WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [params.certificateId, params.userId],
  );
  if (!existing) {
    throw new HttpError(404, 'CERTIFICATE_NOT_FOUND', 'Certificate not found.');
  }

  const now = new Date().toISOString();
  await db.execute(
    'UPDATE certificates SET is_published = ?, published_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    [params.publish ? 1 : 0, params.publish ? now : null, now, params.certificateId, params.userId],
  );

  await recordAuditEvent({
    userId: params.userId,
    action: params.publish ? 'certificate.published' : 'certificate.unpublished',
    targetType: 'certificate',
    targetId: params.certificateId,
    status: 'succeeded',
    metadata: { title: existing.title, category: existing.category },
  });

  const updated = await db.queryOne<RawCertificateRow>(
    'SELECT c.*, f.name AS file_name FROM certificates c LEFT JOIN files f ON f.id = c.file_id WHERE c.id = ?',
    [params.certificateId],
  );
  return mapCertificate(updated!);
}

export async function deleteCertificate(userId: string, certificateId: string): Promise<void> {
  const db = getDbClient();
  const now = new Date().toISOString();
  const res = await db.execute(
    'UPDATE certificates SET deleted_at = ?, is_published = 0, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [now, now, certificateId, userId],
  );
  if (res.changes === 0) {
    throw new HttpError(404, 'CERTIFICATE_NOT_FOUND', 'Certificate not found.');
  }
  await recordAuditEvent({
    userId,
    action: 'certificate.deleted',
    targetType: 'certificate',
    targetId: certificateId,
    status: 'succeeded',
  });
}
