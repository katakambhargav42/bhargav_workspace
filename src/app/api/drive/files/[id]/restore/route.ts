import { requireApiAuth } from '@/server/auth/session';
import { restoreFile } from '@/server/drive/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    await restoreFile(owner.userId, id);
    return jsonOk({ restored: true });
  } catch (err) {
    return handleApiError(err);
  }
}
