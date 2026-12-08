import { requireApiAuth } from '@/server/auth/session';
import { listRepoActions } from '@/server/github/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const actions = await listRepoActions({ owner, repo });
    return jsonOk(actions);
  } catch (err) {
    return handleApiError(err);
  }
}
