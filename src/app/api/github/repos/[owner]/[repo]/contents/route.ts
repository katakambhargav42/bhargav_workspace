import { requireApiAuth } from '@/server/auth/session';
import { getRepoContents } from '@/server/github/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const result = await getRepoContents({
      owner,
      repo,
      ref: searchParams.get('ref') || undefined,
      path: searchParams.get('path') || '',
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
