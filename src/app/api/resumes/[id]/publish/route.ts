import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { publishResumeVersion, unpublishResume } from '@/server/resumes/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const publishSchema = z.object({
  versionId: z.string().uuid(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const { id } = await context.params;
    const body = await readJsonBody(request, publishSchema);
    const result = await publishResumeVersion({
      userId: owner.userId,
      resumeId: id,
      versionId: body.versionId,
      authTime: owner.authTime,
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    await unpublishResume(owner.userId);
    return jsonOk({ unpublished: true });
  } catch (err) {
    return handleApiError(err);
  }
}
