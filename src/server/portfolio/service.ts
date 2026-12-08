import crypto from 'node:crypto';
import { getDbClient, isDatabaseAvailable } from '@/server/db/client';
import { recordAuditEvent } from '@/server/security/audit';
import { HttpError } from '@/server/security/http';
import type { PortfolioContentRecord, PortfolioVersionRecord } from '@/types/workspace';

interface RawPortfolioRow {
  id: string;
  user_id: string;
  section_key: string;
  item_key: string;
  title: string;
  sort_order: number;
  status: 'draft' | 'published' | 'archived';
  draft_payload_json: string;
  published_payload_json: string | null;
  is_approved_for_public: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseJsonObject(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapPortfolioRow(row: RawPortfolioRow): PortfolioContentRecord {
  return {
    id: row.id,
    userId: row.user_id,
    sectionKey: row.section_key,
    itemKey: row.item_key,
    title: row.title,
    sortOrder: Number(row.sort_order),
    status: row.status,
    draftPayload: parseJsonObject(row.draft_payload_json),
    publishedPayload: row.published_payload_json ? parseJsonObject(row.published_payload_json) : null,
    isApprovedForPublic: Boolean(row.is_approved_for_public),
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listPortfolioItems(userId: string): Promise<{
  items: PortfolioContentRecord[];
  versions: PortfolioVersionRecord[];
}> {
  const db = getDbClient();
  const rows = await db.query<RawPortfolioRow>(
    'SELECT * FROM portfolio_content WHERE user_id = ? ORDER BY section_key ASC, sort_order ASC, updated_at DESC',
    [userId],
  );
  const versionRows = await db.query<{
    id: string;
    user_id: string;
    version_number: number;
    snapshot_json: string;
    change_summary: string;
    created_by_action: string;
    created_at: string;
  }>(
    'SELECT * FROM portfolio_versions WHERE user_id = ? ORDER BY version_number DESC LIMIT 25',
    [userId],
  );

  return {
    items: rows.map(mapPortfolioRow),
    versions: versionRows.map((v) => ({
      id: v.id,
      userId: v.user_id,
      versionNumber: Number(v.version_number),
      snapshotJson: v.snapshot_json,
      changeSummary: v.change_summary,
      createdByAction: v.created_by_action,
      createdAt: v.created_at,
    })),
  };
}

export async function upsertPortfolioItem(params: {
  userId: string;
  id?: string;
  sectionKey: string;
  itemKey: string;
  title: string;
  sortOrder?: number;
  draftPayload: Record<string, unknown>;
  isApprovedForPublic?: boolean;
}): Promise<PortfolioContentRecord> {
  const db = getDbClient();
  const now = new Date().toISOString();

  if (params.id) {
    const existing = await db.queryOne<RawPortfolioRow>(
      'SELECT * FROM portfolio_content WHERE id = ? AND user_id = ?',
      [params.id, params.userId],
    );
    if (!existing) {
      throw new HttpError(404, 'PORTFOLIO_ITEM_NOT_FOUND', 'Portfolio item not found.');
    }

    await db.execute(
      `UPDATE portfolio_content
       SET section_key = ?, item_key = ?, title = ?, sort_order = ?,
           draft_payload_json = ?, is_approved_for_public = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        params.sectionKey,
        params.itemKey.trim(),
        params.title.trim(),
        params.sortOrder ?? existing.sort_order,
        JSON.stringify(params.draftPayload),
        params.isApprovedForPublic !== undefined
          ? params.isApprovedForPublic
            ? 1
            : 0
          : existing.is_approved_for_public,
        now,
        params.id,
        params.userId,
      ],
    );

    const updated = await db.queryOne<RawPortfolioRow>(
      'SELECT * FROM portfolio_content WHERE id = ?',
      [params.id],
    );
    return mapPortfolioRow(updated!);
  }

  const id = crypto.randomUUID();
  await db.execute(
    `INSERT INTO portfolio_content (
      id, user_id, section_key, item_key, title, sort_order, status,
      draft_payload_json, published_payload_json, is_approved_for_public,
      published_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, NULL, ?, NULL, ?, ?)
    ON CONFLICT(user_id, section_key, item_key) DO UPDATE SET
      title = excluded.title,
      sort_order = excluded.sort_order,
      draft_payload_json = excluded.draft_payload_json,
      is_approved_for_public = excluded.is_approved_for_public,
      updated_at = excluded.updated_at`,
    [
      id,
      params.userId,
      params.sectionKey,
      params.itemKey.trim(),
      params.title.trim(),
      params.sortOrder ?? 0,
      JSON.stringify(params.draftPayload),
      params.isApprovedForPublic ? 1 : 0,
      now,
      now,
    ],
  );

  const saved = await db.queryOne<RawPortfolioRow>(
    'SELECT * FROM portfolio_content WHERE user_id = ? AND section_key = ? AND item_key = ?',
    [params.userId, params.sectionKey, params.itemKey.trim()],
  );
  return mapPortfolioRow(saved!);
}

export async function deletePortfolioItem(userId: string, id: string): Promise<void> {
  const db = getDbClient();
  const res = await db.execute('DELETE FROM portfolio_content WHERE id = ? AND user_id = ?', [
    id,
    userId,
  ]);
  if (res.changes === 0) {
    throw new HttpError(404, 'PORTFOLIO_ITEM_NOT_FOUND', 'Portfolio item not found.');
  }
  await recordAuditEvent({
    userId,
    action: 'portfolio.item_deleted',
    targetType: 'portfolio_content',
    targetId: id,
    status: 'succeeded',
  });
}

// Explicit allowlist of public keys per item payload to prevent private metadata leakage.
const PUBLIC_PAYLOAD_ALLOWLIST = new Set([
  'fullName',
  'headline',
  'bio',
  'location',
  'email',
  'website',
  'avatarUrl',
  'githubUrl',
  'linkedinUrl',
  'twitterUrl',
  'url',
  'label',
  'category',
  'items',
  'summary',
  'description',
  'role',
  'company',
  'institution',
  'degree',
  'period',
  'startDate',
  'endDate',
  'techStack',
  'repoUrl',
  'liveUrl',
  'highlights',
  'issuer',
  'credentialUrl',
  'metaTitle',
  'metaDescription',
  'ogImageUrl',
]);

function filterPublicPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (PUBLIC_PAYLOAD_ALLOWLIST.has(key)) {
      safe[key] = value;
    }
  }
  return safe;
}

export async function publishApprovedPortfolio(params: {
  userId: string;
  changeSummary?: string;
}): Promise<{ versionNumber: number; publishedCount: number; publishedAt: string }> {
  const db = getDbClient();
  const rows = await db.query<RawPortfolioRow>(
    'SELECT * FROM portfolio_content WHERE user_id = ? ORDER BY section_key ASC, sort_order ASC',
    [params.userId],
  );

  const approved = rows.filter((r) => Boolean(r.is_approved_for_public));
  if (approved.length === 0) {
    throw new HttpError(
      400,
      'NO_APPROVED_PORTFOLIO_ITEMS',
      'Mark at least one portfolio section/item as approved for public release before publishing.',
    );
  }

  const now = new Date().toISOString();
  const maxVer = await db.queryOne<{ max_ver: number | null }>(
    'SELECT MAX(version_number) AS max_ver FROM portfolio_versions WHERE user_id = ?',
    [params.userId],
  );
  const nextVer = Number(maxVer?.max_ver ?? 0) + 1;

  const statements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `UPDATE portfolio_content
            SET status = 'draft', published_payload_json = NULL, published_at = NULL, updated_at = ?
            WHERE user_id = ? AND is_approved_for_public = 0`,
      params: [now, params.userId],
    },
  ];

  const snapshotEntries: Array<{
    id: string;
    sectionKey: string;
    itemKey: string;
    title: string;
    sortOrder: number;
    payload: Record<string, unknown>;
  }> = [];

  for (const item of approved) {
    const safePayload = filterPublicPayload(parseJsonObject(item.draft_payload_json));
    statements.push({
      sql: `UPDATE portfolio_content
            SET status = 'published', published_payload_json = ?, published_at = ?, updated_at = ?
            WHERE id = ? AND user_id = ?`,
      params: [JSON.stringify(safePayload), now, now, item.id, params.userId],
    });
    snapshotEntries.push({
      id: item.id,
      sectionKey: item.section_key,
      itemKey: item.item_key,
      title: item.title,
      sortOrder: Number(item.sort_order),
      payload: safePayload,
    });
  }

  statements.push({
    sql: `INSERT INTO portfolio_versions (
      id, user_id, version_number, snapshot_json, change_summary, created_by_action, created_at
    ) VALUES (?, ?, ?, ?, ?, 'publish', ?)`,
    params: [
      crypto.randomUUID(),
      params.userId,
      nextVer,
      JSON.stringify(snapshotEntries),
      params.changeSummary?.trim() || `Published ${approved.length} approved item(s)`,
      now,
    ],
  });

  await db.batch(statements);

  await recordAuditEvent({
    userId: params.userId,
    action: 'portfolio.published',
    targetType: 'portfolio_version',
    targetId: String(nextVer),
    status: 'succeeded',
    metadata: { publishedCount: approved.length, versionNumber: nextVer },
  });

  return {
    versionNumber: nextVer,
    publishedCount: approved.length,
    publishedAt: now,
  };
}

export async function rollbackPortfolioVersion(params: {
  userId: string;
  versionId: string;
}): Promise<{ restoredCount: number; newVersionNumber: number }> {
  const db = getDbClient();
  const ver = await db.queryOne<{
    id: string;
    version_number: number;
    snapshot_json: string;
  }>('SELECT id, version_number, snapshot_json FROM portfolio_versions WHERE id = ? AND user_id = ?', [
    params.versionId,
    params.userId,
  ]);

  if (!ver) {
    throw new HttpError(404, 'PORTFOLIO_VERSION_NOT_FOUND', 'Portfolio snapshot not found.');
  }

  const snapshot = JSON.parse(ver.snapshot_json) as Array<{
    id: string;
    sectionKey: string;
    itemKey: string;
    title: string;
    sortOrder: number;
    payload: Record<string, unknown>;
  }>;

  const now = new Date().toISOString();
  const maxVer = await db.queryOne<{ max_ver: number | null }>(
    'SELECT MAX(version_number) AS max_ver FROM portfolio_versions WHERE user_id = ?',
    [params.userId],
  );
  const nextVer = Number(maxVer?.max_ver ?? 0) + 1;

  const statements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `UPDATE portfolio_content
            SET status = 'draft', published_payload_json = NULL, published_at = NULL, updated_at = ?
            WHERE user_id = ?`,
      params: [now, params.userId],
    },
  ];

  for (const entry of snapshot) {
    statements.push({
      sql: `INSERT INTO portfolio_content (
        id, user_id, section_key, item_key, title, sort_order, status,
        draft_payload_json, published_payload_json, is_approved_for_public,
        published_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, 1, ?, ?, ?)
      ON CONFLICT(user_id, section_key, item_key) DO UPDATE SET
        title = excluded.title,
        sort_order = excluded.sort_order,
        status = 'published',
        draft_payload_json = excluded.draft_payload_json,
        published_payload_json = excluded.published_payload_json,
        is_approved_for_public = 1,
        published_at = excluded.published_at,
        updated_at = excluded.updated_at`,
      params: [
        entry.id || crypto.randomUUID(),
        params.userId,
        entry.sectionKey,
        entry.itemKey,
        entry.title,
        entry.sortOrder,
        JSON.stringify(entry.payload),
        JSON.stringify(entry.payload),
        now,
        now,
        now,
      ],
    });
  }

  statements.push({
    sql: `INSERT INTO portfolio_versions (
      id, user_id, version_number, snapshot_json, change_summary, created_by_action, created_at
    ) VALUES (?, ?, ?, ?, ?, 'rollback', ?)`,
    params: [
      crypto.randomUUID(),
      params.userId,
      nextVer,
      ver.snapshot_json,
      `Rolled back to version #${ver.version_number}`,
      now,
    ],
  });

  await db.batch(statements);

  await recordAuditEvent({
    userId: params.userId,
    action: 'portfolio.rolled_back',
    targetType: 'portfolio_version',
    targetId: String(ver.version_number),
    status: 'succeeded',
  });

  return { restoredCount: snapshot.length, newVersionNumber: nextVer };
}

export async function getPublicPortfolioPayload(): Promise<{
  apiVersion: 'v1';
  publishedAt: string | null;
  resumeEndpoint: string | null;
  sections: Record<string, Array<{ key: string; title: string; order: number; data: Record<string, unknown> }>>;
}> {
  if (!isDatabaseAvailable()) {
    return { apiVersion: 'v1', publishedAt: null, resumeEndpoint: null, sections: {} };
  }

  const db = getDbClient();
  const rows = await db.query<RawPortfolioRow>(
    `SELECT * FROM portfolio_content
     WHERE status = 'published' AND is_approved_for_public = 1 AND published_payload_json IS NOT NULL
     ORDER BY section_key ASC, sort_order ASC`,
  );

  const resumePub = await db.queryOne<{ id: string }>(
    `SELECT id FROM publications WHERE resource_type = 'resume' AND public_slug = 'resume' AND is_active = 1 LIMIT 1`,
  );

  const sections: Record<
    string,
    Array<{ key: string; title: string; order: number; data: Record<string, unknown> }>
  > = {};
  let latestPublishedAt: string | null = null;

  for (const row of rows) {
    if (row.published_at && (!latestPublishedAt || row.published_at > latestPublishedAt)) {
      latestPublishedAt = row.published_at;
    }
    const list = sections[row.section_key] ?? [];
    list.push({
      key: row.item_key,
      title: row.title,
      order: Number(row.sort_order),
      data: filterPublicPayload(parseJsonObject(row.published_payload_json)),
    });
    sections[row.section_key] = list;
  }

  return {
    apiVersion: 'v1',
    publishedAt: latestPublishedAt,
    resumeEndpoint: resumePub ? '/api/public/resume' : null,
    sections,
  };
}
