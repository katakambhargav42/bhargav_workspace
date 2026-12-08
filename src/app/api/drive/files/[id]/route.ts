import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import {
  getFileDetails,
  permanentlyDeleteFile,
  trashFile,
  updateFileMetadata,
} from '@/server/drive/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const updateFileSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  folderId: z.string().uuid().nullable().optional(),
  category: z.string().min(1).max(64).optional(),
  description: z.string().max(2000).nullable().optional(),
  isFavorite: z.boolean().optional(),
  tags: z.array(z.string().min(1).max(40)).max(15).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const details = await getFileDetails(owner.userId, id);
    return jsonOk(details);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, updateFileSchema);
    const file = await updateFileMetadata({
      userId: owner.userId,
      fileId: id,
      ...body,
    });
    return jsonOk({ file });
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
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const permanent = searchParams.get('permanent') === 'true';

    if (permanent) {
      assertRecentAuth(owner);
      await permanentlyDeleteFile(owner.userId, id);
      return jsonOk({ deleted: true, permanent: true });
    }

    await trashFile(owner.userId, id);
    return jsonOk({ trashed: true });
  } catch (err) {
    return handleApiError(err);
  }
}
