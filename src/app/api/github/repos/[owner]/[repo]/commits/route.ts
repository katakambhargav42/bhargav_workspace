import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { commitStagedChanges, getCommitDetail, listRepoCommits } from '@/server/github/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const commitSchema = z.object({
  branch: z.string().min(1).max(120),
  expectedBaseSha: z.string().min(7).max(64),
  message: z.string().min(1).max(500),
  description: z.string().max(4000).optional(),
  changes: z
    .array(
      z.object({
        path: z.string().min(1).max(400),
        action: z.enum(['upsert', 'delete', 'rename', 'copy', 'delete_folder', 'rename_folder']),
        content: z.string().optional(),
        encoding: z.enum(['utf8', 'base64']).optional(),
        previousPath: z.string().max(400).optional(),
        sourcePath: z.string().max(400).optional(),
      }),
    )
    .min(1)
    .max(50),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const commitSha = searchParams.get('commitSha');

    if (commitSha) {
      const detail = await getCommitDetail({ owner, repo, sha: commitSha });
      return jsonOk({ commit: detail });
    }

    const commits = await listRepoCommits({
      owner,
      repo,
      sha: searchParams.get('sha') || undefined,
      path: searchParams.get('path') || undefined,
      page: Number(searchParams.get('page') || 1),
    });
    return jsonOk({ commits });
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
    assertRecentAuth(auth);
    const { owner, repo } = await context.params;
    const body = await readJsonBody(request, commitSchema, 4 * 1024 * 1024);
    const result = await commitStagedChanges({
      userId: auth.userId,
      owner,
      repo,
      branch: body.branch,
      expectedBaseSha: body.expectedBaseSha,
      message: body.message,
      description: body.description,
      changes: body.changes,
    });
    return jsonOk({ commit: result }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
