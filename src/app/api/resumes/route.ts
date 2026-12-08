import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { createResume, listResumes } from '@/server/resumes/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const createResumeSchema = z.object({
  title: z.string().min(1).max(160),
  variant: z.string().min(1).max(100),
  targetRole: z.string().max(120).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  initialFileId: z.string().uuid().nullable().optional(),
  versionLabel: z.string().max(60).optional(),
  notes: z.string().max(500).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const items = await listResumes(owner.userId);
    return jsonOk({ items });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const body = await readJsonBody(request, createResumeSchema);
    const resume = await createResume({
      userId: owner.userId,
      ...body,
    });
    return jsonOk({ resume }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
