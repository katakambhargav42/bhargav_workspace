import {
  ALLOWED_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  EXTENSION_TO_MIME,
  type AllowedExtension,
} from '@/lib/constants';

export interface SanitizedFilename {
  normalizedFilename: string;
  extension: AllowedExtension;
}

export function sanitizeFilename(rawName: string): {
  ok: true;
  value: SanitizedFilename;
} | {
  ok: false;
  reason: string;
} {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Filename cannot be empty.' };
  }

  // Reject path traversal or directory separators outright
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return { ok: false, reason: 'Filename contains invalid path characters.' };
  }

  const cleaned = trimmed
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.]+/, '');

  const dotIdx = cleaned.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === cleaned.length - 1) {
    return { ok: false, reason: 'File must include a valid extension.' };
  }

  const baseName = cleaned.slice(0, dotIdx).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 140).trim();
  const ext = cleaned.slice(dotIdx + 1).toLowerCase();

  if (!baseName) {
    return { ok: false, reason: 'Filename has no valid base name.' };
  }

  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { ok: false, reason: `Files with .${ext} extension are blocked for security.` };
  }

  if (!ALLOWED_EXTENSIONS.includes(ext as AllowedExtension)) {
    return {
      ok: false,
      reason: `Unsupported file type .${ext}. Supported: ${ALLOWED_EXTENSIONS.join(', ')}.`,
    };
  }

  const typedExt = ext as AllowedExtension;
  return {
    ok: true,
    value: {
      normalizedFilename: `${baseName}.${typedExt}`,
      extension: typedExt,
    },
  };
}

export function validateDeclaredUpload(params: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  maxUploadBytes: number;
}):
  | { ok: true; normalizedFilename: string; extension: AllowedExtension; canonicalMime: string }
  | { ok: false; reason: string } {
  const nameResult = sanitizeFilename(params.filename);
  if (!nameResult.ok) return nameResult;

  const { normalizedFilename, extension } = nameResult.value;
  if (!Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0) {
    return { ok: false, reason: 'File size must be greater than 0 bytes.' };
  }

  if (params.sizeBytes > params.maxUploadBytes) {
    return {
      ok: false,
      reason: `File size exceeds maximum allowed limit of ${Math.round(params.maxUploadBytes / (1024 * 1024))} MB.`,
    };
  }

  const allowedMimes = EXTENSION_TO_MIME[extension];
  const declared = params.mimeType.trim().toLowerCase();
  const matchesDeclared =
    declared === '' ||
    declared === 'application/octet-stream' ||
    allowedMimes.includes(declared);

  if (!matchesDeclared) {
    return {
      ok: false,
      reason: `MIME type "${params.mimeType}" does not match .${extension} files.`,
    };
  }

  return {
    ok: true,
    normalizedFilename,
    extension,
    canonicalMime: allowedMimes[0] ?? 'application/octet-stream',
  };
}

export function inspectFileMagicBytes(
  bytes: Uint8Array,
  extension: AllowedExtension,
): { valid: boolean; detectedMime: string; reason?: string } {
  if (bytes.length === 0) {
    return { valid: false, detectedMime: 'application/octet-stream', reason: 'Uploaded object is empty.' };
  }

  const startsWith = (sig: number[]) =>
    bytes.length >= sig.length && sig.every((byte, idx) => bytes[idx] === byte);

  switch (extension) {
    case 'pdf': {
      // %PDF-
      if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) {
        return { valid: true, detectedMime: 'application/pdf' };
      }
      return { valid: false, detectedMime: 'application/octet-stream', reason: 'Invalid PDF header signature.' };
    }

    case 'png': {
      if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return { valid: true, detectedMime: 'image/png' };
      }
      return { valid: false, detectedMime: 'application/octet-stream', reason: 'Invalid PNG signature.' };
    }

    case 'jpg':
    case 'jpeg': {
      if (startsWith([0xff, 0xd8, 0xff])) {
        return { valid: true, detectedMime: 'image/jpeg' };
      }
      return { valid: false, detectedMime: 'application/octet-stream', reason: 'Invalid JPEG signature.' };
    }

    case 'webp': {
      const isRiff = startsWith([0x52, 0x49, 0x46, 0x46]);
      const isWebp =
        bytes.length >= 12 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50;
      if (isRiff && isWebp) {
        return { valid: true, detectedMime: 'image/webp' };
      }
      return { valid: false, detectedMime: 'application/octet-stream', reason: 'Invalid WEBP signature.' };
    }

    case 'zip':
    case 'docx':
    case 'xlsx':
    case 'pptx': {
      const isZip =
        startsWith([0x50, 0x4b, 0x03, 0x04]) ||
        startsWith([0x50, 0x4b, 0x05, 0x06]) ||
        startsWith([0x50, 0x4b, 0x07, 0x08]);
      if (isZip) {
        return { valid: true, detectedMime: EXTENSION_TO_MIME[extension][0]! };
      }
      return {
        valid: false,
        detectedMime: 'application/octet-stream',
        reason: `Invalid ZIP/OOXML container signature for .${extension}.`,
      };
    }

    case 'txt':
    case 'csv': {
      // Reject binary NUL bytes and HTML/SVG smuggling payloads in text uploads.
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0x00) {
          return {
            valid: false,
            detectedMime: 'application/octet-stream',
            reason: 'Text file contains binary NUL bytes.',
          };
        }
      }
      const snippet = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 1024)).trimStart().toLowerCase();
      if (
        snippet.startsWith('<!doctype html') ||
        snippet.startsWith('<html') ||
        snippet.startsWith('<script') ||
        snippet.startsWith('<svg')
      ) {
        return {
          valid: false,
          detectedMime: 'text/html',
          reason: 'Active HTML/SVG markup is not permitted in text uploads.',
        };
      }
      return { valid: true, detectedMime: extension === 'csv' ? 'text/csv' : 'text/plain' };
    }
  }
}

export function buildValidatedObjectKeys(params: {
  userId: string;
  uploadId: string;
  fileId: string;
  versionNumber: number;
  normalizedFilename: string;
}): { stagingKey: string; finalKey: string } {
  const safeUserId = params.userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeUploadId = params.uploadId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFileId = params.fileId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUserId || !safeUploadId || !safeFileId) {
    throw new Error('Invalid identifier when constructing object keys.');
  }
  const safeName = params.normalizedFilename.replace(/[/\\]/g, '_');
  return {
    stagingKey: `staging/${safeUserId}/${safeUploadId}/${safeName}`,
    finalKey: `vault/${safeUserId}/${safeFileId}/v${params.versionNumber}/${safeUploadId}-${safeName}`,
  };
}

export function isValidObjectKey(key: string): boolean {
  if (!key || key.startsWith('/') || key.includes('..') || key.includes('\\') || key.includes('\0')) {
    return false;
  }
  return /^(staging|vault|published)\/[a-zA-Z0-9._/-]+$/.test(key);
}
