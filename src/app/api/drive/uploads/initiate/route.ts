import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { initiateDirectUpload } from '@/server/drive/uploads';
import { handleApiError, HttpError, jsonOk, readJsonBody } from '@/server/security/http';
import { checkRateLimit } from '@/server/security/rate-limit';

const initiateSchema = z.object({
  filename: z.string().min(1).max(200),
  mimeType: z.string().max(150).default('application/octet-stream'),
  sizeBytes: z.number().int().positive(),
  folderId: z.string().uuid().nullable().optional(),
  category: z.string().min(1).max(64).optional(),
  replaceFileId: z.string().uuid().nullable().optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const rate = await checkRateLimit({
      key: `upload-init:${owner.userId}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      throw new HttpError(429, 'RATE_LIMITED', 'Too many upload requests. Wait a moment before retrying.');
    }

    const body = await readJsonBody(request, initiateSchema);
    const session = await initiateDirectUpload({
      userId: owner.userId,
      filename: body.filename,
      mimeType: body.mimeType,
      sizeBytes: body.sizeBytes,
      folderId: body.folderId ?? null,
      category: body.category,
      replaceFileId: body.replaceFileId ?? null,
      idempotencyKey: body.idempotencyKey,
    });

    return jsonOk(session, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
