import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { abortUploadSession, finalizeDirectUpload } from '@/server/drive/uploads';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const finalizeSchema = z.object({
  notes: z.string().max(400).optional(),
  description: z.string().max(1000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, finalizeSchema);

    const file = await finalizeDirectUpload({
      userId: owner.userId,
      uploadSessionId: id,
      notes: body.notes,
      description: body.description,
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
    await abortUploadSession(owner.userId, id);
    return jsonOk({ aborted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
