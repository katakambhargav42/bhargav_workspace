import { requireApiAuth } from '@/server/auth/session';
import { cleanupAbandonedStagingUploads } from '@/server/drive/uploads';
import { handleApiError, jsonOk } from '@/server/security/http';

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const result = await cleanupAbandonedStagingUploads(owner.userId);
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
