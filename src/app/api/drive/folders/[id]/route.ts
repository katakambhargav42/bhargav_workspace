import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { getDbClient } from '@/server/db/client';
import { updateFolder } from '@/server/drive/service';
import { handleApiError, HttpError, jsonOk, readJsonBody } from '@/server/security/http';

const updateFolderSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  parentId: z.string().uuid().nullable().optional(),
  category: z.string().min(1).max(64).optional(),
  isFavorite: z.boolean().optional(),
  trash: z.boolean().optional(),
  restore: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, updateFolderSchema);
    const folder = await updateFolder({
      userId: owner.userId,
      folderId: id,
      ...body,
    });
    return jsonOk({ folder });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const { id } = await context.params;
    const db = getDbClient();

    const childFiles = await db.queryOne<{ total: number }>(
      'SELECT COUNT(*) AS total FROM files WHERE folder_id = ? AND user_id = ?',
      [id, owner.userId],
    );
    const childFolders = await db.queryOne<{ total: number }>(
      'SELECT COUNT(*) AS total FROM folders WHERE parent_id = ? AND user_id = ?',
      [id, owner.userId],
    );

    if (Number(childFiles?.total ?? 0) > 0 || Number(childFolders?.total ?? 0) > 0) {
      throw new HttpError(
        409,
        'FOLDER_NOT_EMPTY',
        'Move or delete all files and subfolders before permanently deleting this folder.',
      );
    }

    await db.execute('DELETE FROM folders WHERE id = ? AND user_id = ?', [id, owner.userId]);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
