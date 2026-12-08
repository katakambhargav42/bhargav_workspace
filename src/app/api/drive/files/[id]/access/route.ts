import { requireApiAuth } from '@/server/auth/session';
import { issueFileAccessUrl } from '@/server/drive/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') === 'preview' ? 'preview' : 'download';
    const versionId = searchParams.get('versionId') || undefined;

    const access = await issueFileAccessUrl({
      userId: owner.userId,
      fileId: id,
      versionId,
      mode,
    });
    return jsonOk(access);
  } catch (err) {
    return handleApiError(err);
  }
}
