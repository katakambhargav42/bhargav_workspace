import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  assertRecentAuth,
  requireApiAuth,
  revokeAllOwnerSessions,
  revokeSingleSession,
} from '@/server/auth/session';
import { getDbClient } from '@/server/db/client';
import { cleanupAbandonedStagingUploads } from '@/server/drive/uploads';
import { recordAuditEvent } from '@/server/security/audit';
import { handleApiError, jsonOk, privateHeaders, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const securityActionSchema = z.object({
  action: z.enum([
    'revoke_current_session',
    'revoke_all_sessions',
    'cleanup_staging',
    'prune_audit_logs',
  ]),
  retentionDays: z.number().int().min(7).max(365).optional(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const db = getDbClient();
    const { searchParams } = new URL(request.url);

    if (searchParams.get('export') === 'metadata') {
      assertRecentAuth(owner);
      const [folders, files, fileVersions, certificates, resumes, resumeVersions, portfolio] =
        await Promise.all([
          db.query('SELECT * FROM folders WHERE user_id = ?', [owner.userId]),
          db.query('SELECT * FROM files WHERE user_id = ?', [owner.userId]),
          db.query('SELECT * FROM file_versions WHERE user_id = ?', [owner.userId]),
          db.query('SELECT * FROM certificates WHERE user_id = ?', [owner.userId]),
          db.query('SELECT * FROM resumes WHERE user_id = ?', [owner.userId]),
          db.query('SELECT * FROM resume_versions WHERE user_id = ?', [owner.userId]),
          db.query('SELECT * FROM portfolio_content WHERE user_id = ?', [owner.userId]),
        ]);

      await recordAuditEvent({
        userId: owner.userId,
        action: 'backup.metadata_exported',
        targetType: 'workspace',
        targetId: owner.userId,
        status: 'succeeded',
      });

      const manifest = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        ownerEmail: owner.email,
        note: 'Metadata backup only. Credentials, API tokens, and signed URLs are excluded.',
        data: {
          folders,
          files,
          fileVersions,
          certificates,
          resumes,
          resumeVersions,
          portfolio,
        },
      };

      return new NextResponse(JSON.stringify(manifest, null, 2), {
        status: 200,
        headers: privateHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="bhargav-workspace-metadata-backup.json"',
        }),
      });
    }

    const revocations = await db.query<{ jti: string; reason: string; revoked_at: string }>(
      'SELECT jti, reason, revoked_at FROM session_revocations WHERE user_id = ? ORDER BY revoked_at DESC LIMIT 10',
      [owner.userId],
    );

    return jsonOk({
      session: {
        email: owner.email,
        googleSubBound: Boolean(owner.googleSub),
        sessionGeneration: owner.sessionGeneration,
        authTimeIso: new Date(owner.authTime * 1000).toISOString(),
        jtiPrefix: owner.jti.slice(0, 8),
      },
      recentRevocations: revocations,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const body = await readJsonBody(request, securityActionSchema);

    if (body.action === 'revoke_current_session') {
      await revokeSingleSession(owner.userId, owner.jti, 'manual_revoke');
      return jsonOk({ revoked: true });
    }

    if (body.action === 'revoke_all_sessions') {
      const generation = await revokeAllOwnerSessions(owner.userId, owner.jti);
      return jsonOk({ revokedAll: true, newSessionGeneration: generation });
    }

    if (body.action === 'cleanup_staging') {
      const result = await cleanupAbandonedStagingUploads(owner.userId);
      return jsonOk(result);
    }

    if (body.action === 'prune_audit_logs') {
      const days = body.retentionDays ?? 90;
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const db = getDbClient();
      const res = await db.execute(
        'DELETE FROM audit_logs WHERE user_id = ? AND created_at < ?',
        [owner.userId, cutoff],
      );
      await recordAuditEvent({
        userId: owner.userId,
        action: 'audit.retention_pruned',
        targetType: 'audit_logs',
        status: 'succeeded',
        metadata: { retentionDays: days, prunedRows: res.changes },
      });
      return jsonOk({ prunedRows: res.changes });
    }

    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
