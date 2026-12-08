import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { copyFile } from '@/server/drive/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const copySchema = z.object({
  targetFolderId: z.string().uuid().nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, copySchema);
    const file = await copyFile({
      userId: owner.userId,
      fileId: id,
      targetFolderId: body.targetFolderId,
    });
    return jsonOk({ file }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
