import { describe, expect, it } from 'vitest';
import {
  buildValidatedObjectKeys,
  inspectFileMagicBytes,
  isValidObjectKey,
  sanitizeFilename,
  validateDeclaredUpload,
} from '@/server/r2/validation';
import { computeStorageWarningLevel } from '@/server/storage/quota';

describe('R2 filename & upload validation', () => {
  it('rejects traversal and blocked executable/active content extensions', () => {
    expect(sanitizeFilename('../secret.pdf').ok).toBe(false);
    expect(sanitizeFilename('dir/file.pdf').ok).toBe(false);
    expect(sanitizeFilename('payload.html').ok).toBe(false);
    expect(sanitizeFilename('vector.svg').ok).toBe(false);
    expect(sanitizeFilename('installer.exe').ok).toBe(false);
    expect(sanitizeFilename('run.sh').ok).toBe(false);
  });

  it('accepts valid filenames and enforces size & MIME bounds', () => {
    const ok = validateDeclaredUpload({
      filename: 'B.Tech Resume 2026.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024 * 500,
      maxUploadBytes: 50 * 1024 * 1024,
    });
    expect(ok.ok).toBe(true);

    const tooBig = validateDeclaredUpload({
      filename: 'large.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 51 * 1024 * 1024,
      maxUploadBytes: 50 * 1024 * 1024,
    });
    expect(tooBig.ok).toBe(false);

    const mimeMismatch = validateDeclaredUpload({
      filename: 'resume.pdf',
      mimeType: 'image/png',
      sizeBytes: 1024,
      maxUploadBytes: 50 * 1024 * 1024,
    });
    expect(mimeMismatch.ok).toBe(false);
  });

  it('verifies magic-byte signatures and blocks disguised payloads', () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n...');
    expect(inspectFileMagicBytes(pdfBytes, 'pdf')).toEqual({
      valid: true,
      detectedMime: 'application/pdf',
    });

    const fakePdf = new TextEncoder().encode('<script>alert(1)</script>');
    expect(inspectFileMagicBytes(fakePdf, 'pdf').valid).toBe(false);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(inspectFileMagicBytes(pngBytes, 'png')).toEqual({
      valid: true,
      detectedMime: 'image/png',
    });

    const smuggledHtml = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>');
    expect(inspectFileMagicBytes(smuggledHtml, 'txt').valid).toBe(false);

    const cleanCsv = new TextEncoder().encode('name,score\nBhargav,98\n');
    expect(inspectFileMagicBytes(cleanCsv, 'csv')).toEqual({
      valid: true,
      detectedMime: 'text/csv',
    });
  });

  it('builds isolated staging and immutable final object keys', () => {
    const keys = buildValidatedObjectKeys({
      userId: 'user-1',
      uploadId: 'up-123',
      fileId: 'file-456',
      versionNumber: 2,
      normalizedFilename: 'resume.pdf',
    });
    expect(keys.stagingKey).toBe('staging/user-1/up-123/resume.pdf');
    expect(keys.finalKey).toBe('vault/user-1/file-456/v2/up-123-resume.pdf');
    expect(isValidObjectKey(keys.stagingKey)).toBe(true);
    expect(isValidObjectKey(keys.finalKey)).toBe(true);
    expect(isValidObjectKey('../escape')).toBe(false);
  });
});

describe('storage quota thresholds', () => {
  it('computes warning tiers accurately at 70%, 85%, 95%, and 100%', () => {
    expect(computeStorageWarningLevel(40, 100)).toBe('ok');
    expect(computeStorageWarningLevel(70, 100)).toBe('notice');
    expect(computeStorageWarningLevel(85, 100)).toBe('warning');
    expect(computeStorageWarningLevel(95, 100)).toBe('critical');
    expect(computeStorageWarningLevel(100, 0)).toBe('exceeded');
  });
});
