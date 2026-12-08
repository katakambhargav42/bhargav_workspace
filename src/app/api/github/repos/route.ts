import { requireApiAuth } from '@/server/auth/session';
import { listAuthorizedRepositories } from '@/server/github/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const items = await listAuthorizedRepositories(owner.userId);
    return jsonOk({ items });
  } catch (err) {
    return handleApiError(err);
  }
}
