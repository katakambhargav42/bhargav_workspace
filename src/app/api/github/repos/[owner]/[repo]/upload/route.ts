import { z } from 'zod';
import { MAX_GITHUB_UPLOAD_REQUEST_BYTES } from '@/lib/constants';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { normalizeRepoRelativePath } from '@/server/github/safety';
import { uploadFilesToRepo } from '@/server/github/service';
import { handleApiError, HttpError, jsonOk } from '@/server/security/http';
import { checkRateLimit } from '@/server/security/rate-limit';

export const dynamic = 'force-dynamic';

const manifestItemSchema = z.object({
  fieldKey: z.string().min(1),
  relativePath: z.string().min(1).max(400),
  duplicateStrategy: z.enum(['fail', 'replace', 'rename', 'skip']).default('fail'),
  existingSha: z.string().optional(),
});

const uploadMetaSchema = z.object({
  branch: z.string().min(1).max(120),
  destinationDir: z.string().max(300).default(''),
  expectedBaseSha: z.string().min(7).max(64),
  message: z.string().min(1).max(500),
  description: z.string().max(4000).optional(),
  manifest: z.array(manifestItemSchema).min(1).max(50),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    const auth = await requireApiAuth(request);
    assertRecentAuth(auth);

    const rate = await checkRateLimit({
      key: `github-upload:${auth.userId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      throw new HttpError(429, 'RATE_LIMITED', 'Too many upload requests. Wait briefly before retrying.');
    }

    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_GITHUB_UPLOAD_REQUEST_BYTES + 256 * 1024) {
        throw new HttpError(
          413,
          'PAYLOAD_TOO_LARGE',
          'Upload exceeds the 4 MB Vercel Functions request payload limit. Use smaller batches or upload directly on GitHub.',
        );
      }
    }

    const formData = await request.formData();
    const rawMeta = formData.get('metadata');
    if (typeof rawMeta !== 'string') {
      throw new HttpError(400, 'MISSING_METADATA', 'Multipart form field "metadata" is required.');
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawMeta);
    } catch {
      throw new HttpError(400, 'INVALID_METADATA_JSON', 'Upload metadata must be valid JSON.');
    }

    const metaResult = uploadMetaSchema.safeParse(parsedJson);
    if (!metaResult.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', metaResult.error.issues[0]?.message ?? 'Invalid metadata');
    }

    const meta = metaResult.data;
    const destPrefix = normalizeRepoRelativePath(meta.destinationDir);
    const items = [];
    let totalFileBytes = 0;

    for (const entry of meta.manifest) {
      const filePart = formData.get(entry.fieldKey);
      if (!(filePart instanceof File)) {
        throw new HttpError(
          400,
          'MISSING_FILE_PART',
          `Missing uploaded file part for "${entry.relativePath}".`,
        );
      }
      const arrayBuf = await filePart.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      totalFileBytes += buffer.length;
      if (totalFileBytes > MAX_GITHUB_UPLOAD_REQUEST_BYTES) {
        throw new HttpError(
          413,
          'PAYLOAD_TOO_LARGE',
          'Total uploaded file bytes exceed the 4 MB Vercel request limit.',
        );
      }

      const rel = normalizeRepoRelativePath(entry.relativePath);
      const fullPath = destPrefix ? `${destPrefix}/${rel}` : rel;
      items.push({
        path: fullPath,
        buffer,
        duplicateStrategy: entry.duplicateStrategy,
        existingSha: entry.existingSha,
      });
    }

    const { owner, repo } = await context.params;
    const commit = await uploadFilesToRepo({
      userId: auth.userId,
      owner,
      repo,
      branch: meta.branch,
      expectedBaseSha: meta.expectedBaseSha,
      message: meta.message,
      description: meta.description,
      items,
    });

    return jsonOk({ commit }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
