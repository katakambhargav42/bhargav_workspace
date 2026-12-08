import crypto from 'node:crypto';
import { getAuthSecret } from '@/lib/env';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import type { AuditLogRecord, AuditStatus } from '@/types/workspace';

const SENSITIVE_PATTERNS = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /X-Amz-Signature=[a-fA-F0-9]+/gi,
  /X-Amz-Credential=[^&\s]+/gi,
  /X-Amz-Security-Token=[^&\s]+/gi,
  /Signature=[A-Za-z0-9%+/=]+/gi,
  /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g,
  /(access_token|refresh_token|id_token|client_secret|api_token|secret_key)=[^\s&"']+/gi,
];

export function sanitizeErrorSummary(input: unknown): string | null {
  if (!input) return null;
  let text = input instanceof Error ? input.message : String(input);
  for (const pattern of SENSITIVE_PATTERNS) {
    text = text.replace(pattern, '[REDACTED]');
  }
  return text.slice(0, 400);
}

export function hashIpAddress(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const salt = getAuthSecret() ?? 'bhargav-workspace-ephemeral-salt';
  return crypto.createHmac('sha256', salt).update(ip.trim()).digest('hex').slice(0, 24);
}

export function summarizeUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  return ua.replace(/[^\x20-\x7E]/g, '').slice(0, 120);
}

export interface RecordAuditInput {
  userId?: string | null;
  operationId?: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  status: AuditStatus;
  ip?: string | null;
  userAgent?: string | null;
  error?: unknown;
  metadata?: Record<string, unknown>;
}

const FORBIDDEN_METADATA_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'secret',
  'privateKey',
  'private_key',
  'signedUrl',
  'presignedUrl',
  'uploadUrl',
  'downloadUrl',
  'cookie',
  'authorization',
]);

function scrubMetadata(meta: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!meta) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (FORBIDDEN_METADATA_KEYS.has(key)) continue;
    if (typeof value === 'string') {
      clean[key] = sanitizeErrorSummary(value) ?? '';
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      clean[key] = value;
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 20);
    }
  }
  return clean;
}

export async function recordAuditEvent(input: RecordAuditInput): Promise<void> {
  if (!isDatabaseAvailable()) return;

  try {
    const db = getDbClient();
    const id = crypto.randomUUID();
    const operationId = input.operationId ?? crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const cleanMeta = scrubMetadata(input.metadata);
    const errorSummary = sanitizeErrorSummary(input.error);

    await db.execute(
      `INSERT INTO audit_logs (
        id, user_id, operation_id, action, target_type, target_id,
        status, ip_hash, user_agent_summary, error_summary, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.userId ?? null,
        operationId,
        input.action,
        input.targetType,
        input.targetId ?? null,
        input.status,
        hashIpAddress(input.ip),
        summarizeUserAgent(input.userAgent),
        errorSummary,
        JSON.stringify(cleanMeta),
        createdAt,
      ],
    );
  } catch {
    // Audit logging must not crash user-facing requests if DB is momentarily degraded.
  }
}

interface RawAuditRow {
  id: string;
  user_id: string | null;
  operation_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  status: AuditStatus;
  ip_hash: string | null;
  user_agent_summary: string | null;
  error_summary: string | null;
  metadata_json: string;
  created_at: string;
}

export async function listAuditLogs(options: {
  userId: string;
  action?: string;
  status?: AuditStatus;
  limit?: number;
  offset?: number;
}): Promise<{ items: AuditLogRecord[]; total: number }> {
  const db = getDbClient();
  const limit = Math.min(100, Math.max(1, options.limit ?? 40));
  const offset = Math.max(0, options.offset ?? 0);

  const whereParts = ['(user_id = ? OR user_id IS NULL)'];
  const params: unknown[] = [options.userId];

  if (options.action) {
    whereParts.push('action = ?');
    params.push(options.action);
  }
  if (options.status) {
    whereParts.push('status = ?');
    params.push(options.status);
  }

  const whereClause = whereParts.join(' AND ');

  const countRow = await db.queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total FROM audit_logs WHERE ${whereClause}`,
    params,
  );

  const rows = await db.query<RawAuditRow>(
    `SELECT * FROM audit_logs WHERE ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  return {
    total: Number(countRow?.total ?? 0),
    items: rows.map((row) => {
      let metadata: Record<string, unknown> = {};
      try {
        metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
      } catch {
        metadata = {};
      }
      return {
        id: row.id,
        userId: row.user_id,
        operationId: row.operation_id,
        action: row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        status: row.status,
        ipHash: row.ip_hash,
        userAgentSummary: row.user_agent_summary,
        errorSummary: row.error_summary,
        metadata,
        createdAt: row.created_at,
      };
    }),
  };
}
