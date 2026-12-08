import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { getRepositoryOverview, toggleRepositoryFavorite } from '@/server/github/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const patchRepoSchema = z.object({
  isFavorite: z.boolean(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    const auth = await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const overview = await getRepositoryOverview(auth.userId, owner, repo);
    return jsonOk(overview);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    const auth = await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const body = await readJsonBody(request, patchRepoSchema);
    await toggleRepositoryFavorite({
      userId: auth.userId,
      owner,
      repo,
      isFavorite: body.isFavorite,
    });
    return jsonOk({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}
