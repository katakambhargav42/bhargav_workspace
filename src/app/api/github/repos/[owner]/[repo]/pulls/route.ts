import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import {
  createPullRequest,
  getPullRequestDetail,
  listPullRequests,
  mergePullRequest,
} from '@/server/github/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const createPrSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().max(10_000).optional(),
  head: z.string().min(1).max(120),
  base: z.string().min(1).max(120),
});

const mergePrSchema = z.object({
  pullNumber: z.number().int().positive(),
  mergeMethod: z.enum(['merge', 'squash', 'rebase']).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const num = searchParams.get('number');
    if (num) {
      const detail = await getPullRequestDetail({ owner, repo, pullNumber: Number(num) });
      return jsonOk({ pullRequest: detail });
    }
    const stateParam = searchParams.get('state');
    const state =
      stateParam === 'open' || stateParam === 'closed' || stateParam === 'all'
        ? stateParam
        : 'open';
    const items = await listPullRequests({ owner, repo, state });
    return jsonOk({ items });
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
    const body = await readJsonBody(request, createPrSchema);
    const pr = await createPullRequest({
      userId: auth.userId,
      owner,
      repo,
      ...body,
    });
    return jsonOk({ pullRequest: pr }, 201);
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
    assertRecentAuth(auth);
    const { owner, repo } = await context.params;
    const body = await readJsonBody(request, mergePrSchema);
    const result = await mergePullRequest({
      userId: auth.userId,
      owner,
      repo,
      pullNumber: body.pullNumber,
      mergeMethod: body.mergeMethod,
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
