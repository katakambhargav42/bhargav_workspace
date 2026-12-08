import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { createFolder } from '@/server/drive/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const createFolderSchema = z.object({
  name: z.string().min(1).max(120),
  parentId: z.string().uuid().nullable().optional(),
  category: z.string().min(1).max(64).optional(),
  color: z.string().max(32).nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const body = await readJsonBody(request, createFolderSchema);
    const folder = await createFolder({
      userId: owner.userId,
      name: body.name,
      parentId: body.parentId ?? null,
      category: body.category,
      color: body.color ?? null,
    });
    return jsonOk({ folder }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
