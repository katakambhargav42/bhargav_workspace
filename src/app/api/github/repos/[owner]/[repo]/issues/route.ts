import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { createRepoIssue, listRepoIssues, updateRepoIssue } from '@/server/github/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const createIssueSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().max(10_000).optional(),
});

const patchIssueSchema = z.object({
  issueNumber: z.number().int().positive(),
  title: z.string().min(1).max(200).optional(),
  body: z.string().max(10_000).optional(),
  state: z.enum(['open', 'closed']).optional(),
  comment: z.string().max(5000).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const stateParam = searchParams.get('state');
    const state =
      stateParam === 'open' || stateParam === 'closed' || stateParam === 'all'
        ? stateParam
        : 'open';
    const items = await listRepoIssues({ owner, repo, state });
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
    const body = await readJsonBody(request, createIssueSchema);
    const issue = await createRepoIssue({
      userId: auth.userId,
      owner,
      repo,
      ...body,
    });
    return jsonOk({ issue }, 201);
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
    const body = await readJsonBody(request, patchIssueSchema);
    await updateRepoIssue({
      userId: auth.userId,
      owner,
      repo,
      ...body,
    });
    return jsonOk({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}
