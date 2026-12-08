import { requireApiAuth } from '@/server/auth/session';
import { listBranchTreePaths } from '@/server/github/service';
import { handleApiError, HttpError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const branch = searchParams.get('branch');
    if (!branch) {
      throw new HttpError(400, 'MISSING_BRANCH', 'Query parameter "branch" is required.');
    }
    const tree = await listBranchTreePaths({ owner, repo, branch });
    return jsonOk(tree);
  } catch (err) {
    return handleApiError(err);
  }
}
