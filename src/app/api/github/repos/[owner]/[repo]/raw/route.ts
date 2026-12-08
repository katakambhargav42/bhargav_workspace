import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getRepoRawFile } from '@/server/github/service';
import { handleApiError, HttpError, privateHeaders } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) {
  try {
    await requireApiAuth(request);
    const { owner, repo } = await context.params;
    const { searchParams } = new URL(request.url);
    const filePath = searchParams.get('path');
    const ref = searchParams.get('ref') || undefined;
    const mode = searchParams.get('mode') === 'preview' ? 'preview' : 'download';

    if (!filePath) {
      throw new HttpError(400, 'MISSING_PATH', 'Query parameter "path" is required.');
    }

    const file = await getRepoRawFile({ owner, repo, ref, path: filePath });
    const safeName = file.name.replace(/["\\\r\n]/g, '_');

    if (mode === 'preview' && !file.previewMime) {
      throw new HttpError(
        400,
        'PREVIEW_UNSUPPORTED',
        'Inline preview is restricted to PDFs and safe raster images. Download the file instead.',
      );
    }

    const isInline = mode === 'preview' && Boolean(file.previewMime);
    const contentType = isInline ? file.previewMime! : 'application/octet-stream';
    const disposition = isInline
      ? `inline; filename="${safeName}"`
      : `attachment; filename="${safeName}"`;

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: privateHeaders({
        'Content-Type': contentType,
        'Content-Length': String(file.size),
        'Content-Disposition': disposition,
        'X-Content-Type-Options': 'nosniff',
        ...(isInline ? { 'Content-Security-Policy': "sandbox; default-src 'none'" } : {}),
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
