import { parseEnv } from '@/lib/env';
import { getDbClient } from '@/server/db/client';
import { HttpError } from '@/server/security/http';
import type { StorageBreakdown } from '@/types/workspace';

export function computeStorageWarningLevel(
  usedPercent: number,
  remainingBytes: number,
): StorageBreakdown['warningLevel'] {
  if (remainingBytes <= 0 || usedPercent >= 100) return 'exceeded';
  if (usedPercent >= 95) return 'critical';
  if (usedPercent >= 85) return 'warning';
  if (usedPercent >= 70) return 'notice';
  return 'ok';
}

export async function getStorageBreakdown(userId: string): Promise<StorageBreakdown> {
  const env = parseEnv();
  const db = getDbClient();
  const now = new Date().toISOString();

  const userRow = await db.queryOne<{
    storage_quota_bytes: number;
    max_upload_bytes: number;
  }>('SELECT storage_quota_bytes, max_upload_bytes FROM users WHERE id = ?', [userId]);

  const quotaBytes = userRow?.storage_quota_bytes ?? env.STORAGE_QUOTA_BYTES;
  const maxUploadBytes = userRow?.max_upload_bytes ?? env.MAX_UPLOAD_BYTES;

  const activeRow = await db.queryOne<{ total: number }>(
    'SELECT COALESCE(SUM(size_bytes), 0) AS total FROM files WHERE user_id = ? AND deleted_at IS NULL',
    [userId],
  );

  const trashedRow = await db.queryOne<{ total: number }>(
    'SELECT COALESCE(SUM(size_bytes), 0) AS total FROM files WHERE user_id = ? AND deleted_at IS NOT NULL',
    [userId],
  );

  const prevVersionsRow = await db.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(fv.size_bytes), 0) AS total
     FROM file_versions fv
     JOIN files f ON f.id = fv.file_id
     WHERE fv.user_id = ? AND (f.current_version_id IS NULL OR fv.id != f.current_version_id)`,
    [userId],
  );

  const pendingRow = await db.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(declared_size_bytes), 0) AS total
     FROM upload_sessions
     WHERE user_id = ? AND status IN ('pending', 'uploaded') AND expires_at > ?`,
    [userId, now],
  );

  const publicationsRow = await db.queryOne<{ total: number }>(
    'SELECT COALESCE(SUM(size_bytes), 0) AS total FROM publications WHERE user_id = ? AND is_active = 1',
    [userId],
  );

  const activeFilesBytes = Number(activeRow?.total ?? 0);
  const previousVersionsBytes = Number(prevVersionsRow?.total ?? 0);
  const trashedBytes = Number(trashedRow?.total ?? 0);
  const pendingUploadsBytes = Number(pendingRow?.total ?? 0);
  const publicationsBytes = Number(publicationsRow?.total ?? 0);

  const totalTrackedBytes =
    activeFilesBytes +
    previousVersionsBytes +
    trashedBytes +
    pendingUploadsBytes +
    publicationsBytes;

  const remainingBytes = Math.max(0, quotaBytes - totalTrackedBytes);
  const usedPercent = quotaBytes > 0 ? Math.min(100, (totalTrackedBytes / quotaBytes) * 100) : 100;

  return {
    activeFilesBytes,
    previousVersionsBytes,
    trashedBytes,
    pendingUploadsBytes,
    publicationsBytes,
    totalTrackedBytes,
    quotaBytes,
    remainingBytes,
    usedPercent: Number(usedPercent.toFixed(2)),
    warningLevel: computeStorageWarningLevel(usedPercent, remainingBytes),
    maxUploadBytes,
  };
}

export async function assertQuotaAvailable(
  userId: string,
  requestedBytes: number,
): Promise<StorageBreakdown> {
  const breakdown = await getStorageBreakdown(userId);
  if (breakdown.totalTrackedBytes + requestedBytes > breakdown.quotaBytes) {
    throw new HttpError(
      413,
      'STORAGE_QUOTA_EXCEEDED',
      `Upload exceeds workspace quota (${breakdown.remainingBytes} bytes remaining). Clean up trash or historical versions first.`,
    );
  }
  return breakdown;
}
