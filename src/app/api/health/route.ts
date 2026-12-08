import { NextResponse } from 'next/server';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';

export const dynamic = 'force-dynamic';

export async function GET() {
  let dbStatus: { ok: boolean; mode: string; latencyMs: number; error?: string } = {
    ok: false,
    mode: 'unconfigured',
    latencyMs: 0,
  };

  if (isDatabaseAvailable()) {
    try {
      dbStatus = await getDbClient().healthCheck();
    } catch (err) {
      dbStatus = {
        ok: false,
        mode: 'error',
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'Database check failed',
      };
    }
  }

  return NextResponse.json(
    {
      status: dbStatus.ok ? 'ok' : 'degraded',
      service: 'bhargav-workspace',
      database: {
        ok: dbStatus.ok,
        mode: dbStatus.mode,
        latencyMs: dbStatus.latencyMs,
      },
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    },
  );
}
