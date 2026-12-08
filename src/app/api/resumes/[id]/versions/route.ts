import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import {
  addResumeVersion,
  deleteResumeVersion,
  setCurrentResumeVersion,
} from '@/server/resumes/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const addVersionSchema = z.object({
  fileId: z.string().uuid(),
  versionLabel: z.string().min(1).max(60),
  notes: z.string().max(500).nullable().optional(),
});

const setCurrentSchema = z.object({
  versionId: z.string().uuid(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, addVersionSchema);
    const version = await addResumeVersion({
      userId: owner.userId,
      resumeId: id,
      fileId: body.fileId,
      versionLabel: body.versionLabel,
      notes: body.notes,
    });
    return jsonOk({ version }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, setCurrentSchema);
    await setCurrentResumeVersion({
      userId: owner.userId,
      resumeId: id,
      versionId: body.versionId,
    });
    return jsonOk({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const versionId = searchParams.get('versionId');
    if (!versionId) {
      return jsonOk({ error: 'versionId query parameter required' }, 400);
    }
    await deleteResumeVersion({
      userId: owner.userId,
      resumeId: id,
      versionId,
    });
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
