import { NextResponse } from 'next/server';
import { getPublicPortfolioPayload } from '@/server/portfolio/service';
import { hashIpAddress } from '@/server/security/audit';
import { getClientIp } from '@/server/security/origin';
import { checkRateLimit } from '@/server/security/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const ipHash = hashIpAddress(getClientIp(request)) ?? 'anonymous';
  const rate = await checkRateLimit({
    key: `public-portfolio-v1:${ipHash}`,
    limit: 120,
    windowMs: 60_000,
  });

  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Retry shortly.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(rate.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  const payload = await getPublicPortfolioPayload();

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=120',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
