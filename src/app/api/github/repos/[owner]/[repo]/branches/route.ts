import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { compareRepoBranches, createRepoBranch, getRepositoryOverview } from '@/server/github/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const createBranchSchema = z.object({
  newBranch: z.string().min(1).max(120),
  fromBranch: z.string().min(1).max(120),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    const auth = await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const base = searchParams.get('base');
    const head = searchParams.get('head');

    if (base && head) {
      const comparison = await compareRepoBranches({ owner, repo, base, head });
      return jsonOk({ comparison });
    }

    const overview = await getRepositoryOverview(auth.userId, owner, repo);
    return jsonOk({ branches: overview.branches, defaultBranch: overview.repo.defaultBranch });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    const auth = await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const body = await readJsonBody(request, createBranchSchema);
    const branch = await createRepoBranch({
      userId: auth.userId,
      owner,
      repo,
      newBranch: body.newBranch,
      fromBranch: body.fromBranch,
    });
    return jsonOk({ branch }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
