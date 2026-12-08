import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCertificate, setCertificatePublished } from '@/server/certificates/service';
import { createTestDbClient, setDbClientForTests } from '@/server/db/client';
import {
  abortUploadSession,
  finalizeDirectUpload,
  initiateDirectUpload,
  type R2StorageAdapter,
} from '@/server/drive/uploads';
import {
  copyFile,
  createFolder,
  listDriveItems,
  permanentlyDeleteFile,
  restoreFile,
  trashFile,
  updateFileMetadata,
  updateFolder,
} from '@/server/drive/service';
import {
  addResumeVersion,
  createResume,
  publishResumeVersion,
  resolvePublicResumeSignedUrl,
  unpublishResume,
  type ResumePublicationAdapter,
} from '@/server/resumes/service';
import {
  getPublicPortfolioPayload,
  publishApprovedPortfolio,
  rollbackPortfolioVersion,
  upsertPortfolioItem,
} from '@/server/portfolio/service';
import { requireApiAuth } from '@/server/auth/session';
import { listAuditLogs, sanitizeErrorSummary } from '@/server/security/audit';

function createMemoryR2Mock() {
  const buckets = {
    private: new Map<string, { bytes: Uint8Array; contentType: string }>(),
    public: new Map<string, { bytes: Uint8Array; contentType: string }>(),
  };

  const uploadAdapter: R2StorageAdapter = {
    async createPresignedUploadUrl({ key }) {
      return {
        uploadUrl: `https://mock-r2.local/upload/${encodeURIComponent(key)}`,
        bucketName: 'bhargav-private',
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      };
    },
    async headR2Object(role, key) {
      const obj = buckets[role].get(key);
      if (!obj) return { exists: false, contentLength: 0 };
      return { exists: true, contentLength: obj.bytes.length, contentType: obj.contentType };
    },
    async readR2ObjectPrefix(role, key, maxBytes = 8192) {
      const obj = buckets[role].get(key);
      if (!obj) return new Uint8Array(0);
      return obj.bytes.slice(0, maxBytes);
    },
    async computeR2ObjectSha256(role, key) {
      const obj = buckets[role].get(key);
      const crypto = await import('node:crypto');
      return crypto.createHash('sha256').update(obj!.bytes).digest('hex');
    },
    async copyR2Object({ sourceRole, sourceKey, destRole, destKey, contentType }) {
      const src = buckets[sourceRole].get(sourceKey);
      if (!src) throw new Error('Source object missing');
      buckets[destRole].set(destKey, {
        bytes: src.bytes,
        contentType: contentType ?? src.contentType,
      });
    },
    async deleteR2Object(role, key) {
      buckets[role].delete(key);
    },
  };

  const resumeAdapter: ResumePublicationAdapter = {
    copyR2Object: uploadAdapter.copyR2Object,
    deleteR2Object: uploadAdapter.deleteR2Object,
    async createPresignedDownloadUrl({ key }) {
      return {
        downloadUrl: `https://mock-r2.local/public-signed/${encodeURIComponent(key)}`,
        expiresAt: new Date(Date.now() + 180_000).toISOString(),
      };
    },
  };

  return { buckets, uploadAdapter, resumeAdapter };
}

describe('Workspace integration workflows (SQLite + mocked R2 network boundary)', () => {
  const userId = 'owner-user-1';

  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ADMIN_EMAIL', 'bhargav@example.com');
    vi.stubEnv('AUTH_SECRET', 'integration-test-secret-minimum-32-chars');
    vi.stubEnv('AUTH_GOOGLE_ID', 'test-google-id');
    vi.stubEnv('AUTH_GOOGLE_SECRET', 'test-google-secret');
    vi.stubEnv('R2_ACCOUNT_ID', 'test-account');
    vi.stubEnv('R2_PRIVATE_BUCKET', 'bhargav-private');
    vi.stubEnv('R2_PRIVATE_ACCESS_KEY_ID', 'key');
    vi.stubEnv('R2_PRIVATE_SECRET_ACCESS_KEY', 'secret');
    vi.stubEnv('R2_PUBLIC_BUCKET', 'bhargav-public');
    vi.stubEnv('R2_PUBLIC_ACCESS_KEY_ID', 'pub-key');
    vi.stubEnv('R2_PUBLIC_SECRET_ACCESS_KEY', 'pub-secret');

    const db = createTestDbClient(':memory:');
    setDbClientForTests(db);
    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO users (id, email, name, session_generation, storage_quota_bytes, max_upload_bytes, created_at, updated_at)
       VALUES (?, 'bhargav@example.com', 'Bhargav', 1, 10485760, 5242880, ?, ?)`,
      [userId, now, now],
    );
  });

  afterEach(() => {
    setDbClientForTests(null);
    vi.unstubAllEnvs();
  });

  it('completes folder hierarchy, direct upload finalization, trash/restore, and permanent delete', async () => {
    const { buckets, uploadAdapter } = createMemoryR2Mock();

    const parent = await createFolder({ userId, name: 'Academics', category: 'Education' });
    const child = await createFolder({
      userId,
      name: 'Semesters',
      parentId: parent.id,
      category: 'Education',
    });

    // Moving parent into its own child must be rejected
    await expect(
      updateFolder({ userId, folderId: parent.id, parentId: child.id }),
    ).rejects.toThrow();

    const pdfContent = new TextEncoder().encode('%PDF-1.7\nBhargav Transcript\n');
    const initiated = await initiateDirectUpload(
      {
        userId,
        filename: 'transcript.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdfContent.length,
        folderId: child.id,
        category: 'Education',
        idempotencyKey: 'idem-1',
      },
      uploadAdapter,
    );

    // Put bytes into mock staging bucket
    buckets.private.set(initiated.stagingKey, {
      bytes: pdfContent,
      contentType: 'application/pdf',
    });

    const finalized = await finalizeDirectUpload(
      { userId, uploadSessionId: initiated.uploadSessionId },
      uploadAdapter,
    );

    expect(finalized.name).toBe('transcript.pdf');
    expect(finalized.detectedMime).toBe('application/pdf');
    expect(buckets.private.has(initiated.stagingKey)).toBe(false);
    expect(buckets.private.has(finalized.objectKey)).toBe(true);

    // Idempotent second call returns same record without error
    const finalizedAgain = await finalizeDirectUpload(
      { userId, uploadSessionId: initiated.uploadSessionId },
      uploadAdapter,
    );
    expect(finalizedAgain.id).toBe(finalized.id);

    await updateFileMetadata({
      userId,
      fileId: finalized.id,
      tags: ['btech', 'official'],
      isFavorite: true,
    });

    const copy = await copyFile(
      { userId, fileId: finalized.id },
      uploadAdapter.copyR2Object,
      uploadAdapter.deleteR2Object,
    );
    expect(copy.name).toBe('transcript (Copy).pdf');

    await trashFile(userId, finalized.id);
    const trashList = await listDriveItems({ userId, view: 'trash' });
    expect(trashList.files.some((f) => f.id === finalized.id)).toBe(true);

    await restoreFile(userId, finalized.id);
    const activeList = await listDriveItems({ userId, folderId: child.id });
    expect(activeList.files.some((f) => f.id === finalized.id)).toBe(true);

    await permanentlyDeleteFile(userId, finalized.id, uploadAdapter.deleteR2Object);
    expect(buckets.private.has(finalized.objectKey)).toBe(false);
  });

  it('rejects disguised uploads, cleans staging, and supports aborting pending uploads', async () => {
    const { buckets, uploadAdapter } = createMemoryR2Mock();

    const evilBytes = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const init = await initiateDirectUpload(
      {
        userId,
        filename: 'fake.pdf',
        mimeType: 'application/pdf',
        sizeBytes: evilBytes.length,
      },
      uploadAdapter,
    );
    buckets.private.set(init.stagingKey, { bytes: evilBytes, contentType: 'application/pdf' });

    await expect(
      finalizeDirectUpload({ userId, uploadSessionId: init.uploadSessionId }, uploadAdapter),
    ).rejects.toThrow(/Invalid PDF header/);

    expect(buckets.private.has(init.stagingKey)).toBe(false);

    const aborted = await initiateDirectUpload(
      {
        userId,
        filename: 'abandoned.txt',
        mimeType: 'text/plain',
        sizeBytes: 12,
      },
      uploadAdapter,
    );
    buckets.private.set(aborted.stagingKey, {
      bytes: new TextEncoder().encode('hello world!'),
      contentType: 'text/plain',
    });
    await abortUploadSession(userId, aborted.uploadSessionId, uploadAdapter);
    expect(buckets.private.has(aborted.stagingKey)).toBe(false);
  });

  it('publishes and unpublishes resume versions without stale exposure', async () => {
    const { buckets, uploadAdapter, resumeAdapter } = createMemoryR2Mock();
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\nResume v1');
    const up = await initiateDirectUpload(
      { userId, filename: 'resume-fs.pdf', mimeType: 'application/pdf', sizeBytes: pdfBytes.length },
      uploadAdapter,
    );
    buckets.private.set(up.stagingKey, { bytes: pdfBytes, contentType: 'application/pdf' });
    const file = await finalizeDirectUpload({ userId, uploadSessionId: up.uploadSessionId }, uploadAdapter);

    const resume = await createResume({
      userId,
      title: 'Full Stack Resume',
      variant: 'Full Stack Developer',
      initialFileId: file.id,
      versionLabel: 'v1.0',
    });
    const addedVer = await addResumeVersion({
      userId,
      resumeId: resume.id,
      fileId: file.id,
      versionLabel: 'v1.1',
      notes: 'Updated summary',
    });
    const versionId = addedVer.id;

    // Before publishing, public endpoint resolves null
    expect(await resolvePublicResumeSignedUrl(resumeAdapter)).toBeNull();

    const pub = await publishResumeVersion(
      { userId, resumeId: resume.id, versionId, authTime: Math.floor(Date.now() / 1000) },
      resumeAdapter,
    );
    expect(buckets.public.has(pub.publicObjectKey)).toBe(true);

    const live = await resolvePublicResumeSignedUrl(resumeAdapter);
    expect(live?.downloadUrl).toContain('public-signed');

    await unpublishResume(userId, resumeAdapter);
    expect(buckets.public.has(pub.publicObjectKey)).toBe(false);
    expect(await resolvePublicResumeSignedUrl(resumeAdapter)).toBeNull();
  });

  it('projects only approved portfolio fields and supports rollback', async () => {
    await upsertPortfolioItem({
      userId,
      sectionKey: 'projects',
      itemKey: 'proj-public',
      title: 'Public Project',
      sortOrder: 1,
      isApprovedForPublic: true,
      draftPayload: {
        description: 'Open workspace tool',
        privateInternalNote: 'DO NOT EXPOSE',
      },
    });
    await upsertPortfolioItem({
      userId,
      sectionKey: 'projects',
      itemKey: 'proj-secret',
      title: 'Unapproved Draft',
      sortOrder: 2,
      isApprovedForPublic: false,
      draftPayload: { description: 'Stealth draft' },
    });

    const pubResult = await publishApprovedPortfolio({ userId, changeSummary: 'Initial release' });
    expect(pubResult.publishedCount).toBe(1);

    const publicData = await getPublicPortfolioPayload();
    const projectItems = publicData.sections.projects ?? [];
    expect(projectItems).toHaveLength(1);
    expect(projectItems[0]?.data).toEqual({ description: 'Open workspace tool' });
    expect(projectItems[0]?.data).not.toHaveProperty('privateInternalNote');

    // Rollback check
    const db = (await import('@/server/db/client')).getDbClient();
    const ver = await db.queryOne<{ id: string }>(
      'SELECT id FROM portfolio_versions WHERE user_id = ? ORDER BY version_number DESC LIMIT 1',
      [userId],
    );
    const rb = await rollbackPortfolioVersion({ userId, versionId: ver!.id });
    expect(rb.restoredCount).toBe(1);
  });

  it('rejects unauthorized API requests and scrubs secrets from audit logs', async () => {
    const req = new Request('http://localhost:3000/api/drive/items', { method: 'GET' });
    await expect(requireApiAuth(req)).rejects.toMatchObject({ status: 401 });

    const scrubbed = sanitizeErrorSummary(
      'Failed uploading to https://r2.example.com/file?X-Amz-Signature=deadbeef1234&Authorization=Bearer secret.jwt.token',
    );
    expect(scrubbed).not.toContain('deadbeef1234');
    expect(scrubbed).toContain('[REDACTED]');

    const audit = await listAuditLogs({ userId, limit: 20 });
    expect(Array.isArray(audit.items)).toBe(true);
  });

  it('enforces storage quota limits and deliberate certificate publication', async () => {
    const { uploadAdapter } = createMemoryR2Mock();

    // User quota in beforeEach is 10 MiB; requesting 12 MiB must reject
    await expect(
      initiateDirectUpload(
        {
          userId,
          filename: 'oversized.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 12 * 1024 * 1024,
        },
        uploadAdapter,
      ),
    ).rejects.toMatchObject({ status: 413 });

    const cert = await createCertificate({
      userId,
      title: 'B.Tech 6th Semester Marksheet',
      category: 'School & College Marksheet',
      issuingOrganization: 'JNTUH',
      issueDate: '2026-05-15',
    });
    expect(cert.isPublished).toBe(false);

    const published = await setCertificatePublished({
      userId,
      certificateId: cert.id,
      publish: true,
    });
    expect(published.isPublished).toBe(true);
  });
});
