import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { getDbClient } from '@/server/db/client';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';
import { getAppPreferences, saveAppPreferences } from '@/server/settings/service';
import { getStorageBreakdown } from '@/server/storage/quota';

export const dynamic = 'force-dynamic';

const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  driveViewMode: z.enum(['grid', 'list']).optional(),
  sidebarCollapsed: z.boolean().optional(),
  editorTheme: z.enum(['vs-dark', 'vs', 'hc-black']).optional(),
  editorFontSize: z.number().int().min(11).max(24).optional(),
  editorWordWrap: z.boolean().optional(),
  trashRetentionDays: z.number().int().min(1).max(365).optional(),
  maxFileVersionsToKeep: z.number().int().min(1).max(100).optional(),
  auditLogRetentionDays: z.number().int().min(7).max(365).optional(),
  quotaWarnAtPercent: z.number().int().min(50).max(95).optional(),
  customCategories: z.array(z.string().min(1).max(50)).max(30).optional(),
  storageQuotaBytes: z.number().int().min(100 * 1024 * 1024).max(100 * 1024 * 1024 * 1024).optional(),
  maxUploadBytes: z.number().int().min(1024 * 1024).max(250 * 1024 * 1024).optional(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const [preferences, storage] = await Promise.all([
      getAppPreferences(owner.userId),
      getStorageBreakdown(owner.userId),
    ]);
    return jsonOk({ preferences, storage });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const body = await readJsonBody(request, preferencesSchema);

    const { storageQuotaBytes, maxUploadBytes, ...prefPatch } = body;

    if (storageQuotaBytes !== undefined || maxUploadBytes !== undefined) {
      const db = getDbClient();
      const now = new Date().toISOString();
      if (storageQuotaBytes !== undefined) {
        await db.execute('UPDATE users SET storage_quota_bytes = ?, updated_at = ? WHERE id = ?', [
          storageQuotaBytes,
          now,
          owner.userId,
        ]);
      }
      if (maxUploadBytes !== undefined) {
        await db.execute('UPDATE users SET max_upload_bytes = ?, updated_at = ? WHERE id = ?', [
          maxUploadBytes,
          now,
          owner.userId,
        ]);
      }
    }

    const preferences = await saveAppPreferences(owner.userId, prefPatch);
    const storage = await getStorageBreakdown(owner.userId);
    return jsonOk({ preferences, storage });
  } catch (err) {
    return handleApiError(err);
  }
}
