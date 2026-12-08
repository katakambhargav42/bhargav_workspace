import { NextResponse } from 'next/server';
import { resolvePublicResumeSignedUrl } from '@/server/resumes/service';
import { hashIpAddress } from '@/server/security/audit';
import { getClientIp } from '@/server/security/origin';
import { checkRateLimit } from '@/server/security/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const ipHash = hashIpAddress(getClientIp(request)) ?? 'anonymous';
  const rate = await checkRateLimit({
    key: `public-resume:${ipHash}`,
    limit: 60,
    windowMs: 60_000,
  });

  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Retry shortly.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(rate.retryAfterSeconds),
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    );
  }

  const resolved = await resolvePublicResumeSignedUrl();
  if (!resolved) {
    return NextResponse.json(
      {
        available: false,
        message: 'No resume is currently published.',
      },
      {
        status: 404,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    );
  }

  const { searchParams } = new URL(request.url);
  if (searchParams.get('format') === 'json') {
    return NextResponse.json(
      {
        available: true,
        publishedAt: resolved.publishedAt,
        downloadUrl: resolved.downloadUrl,
        expiresAt: resolved.expiresAt,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    );
  }

  return NextResponse.redirect(resolved.downloadUrl, {
    status: 307,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
