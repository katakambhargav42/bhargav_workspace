import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { listAuditLogs } from '@/server/security/audit';
import { handleApiError, jsonOk, privateHeaders } from '@/server/security/http';
import type { AuditStatus } from '@/types/workspace';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action') || undefined;
    const statusParam = searchParams.get('status');
    const status =
      statusParam && ['requested', 'succeeded', 'failed', 'rejected'].includes(statusParam)
        ? (statusParam as AuditStatus)
        : undefined;
    const limit = Number(searchParams.get('limit') || 40);
    const offset = Number(searchParams.get('offset') || 0);

    const data = await listAuditLogs({
      userId: owner.userId,
      action,
      status,
      limit,
      offset,
    });

    if (searchParams.get('export') === 'json') {
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: data.items.length,
          events: data.items,
        },
        null,
        2,
      );
      return new NextResponse(payload, {
        status: 200,
        headers: privateHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="bhargav-workspace-audit-export.json"',
        }),
      });
    }

    return jsonOk(data);
  } catch (err) {
    return handleApiError(err);
  }
}
