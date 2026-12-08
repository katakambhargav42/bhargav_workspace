import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { parseEnv } from '@/lib/env';
import { sanitizeErrorSummary } from './audit';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function privateHeaders(extra?: Record<string, string>): HeadersInit {
  return {
    'Cache-Control': 'no-store, private, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
    ...extra,
  };
}

export function jsonOk<T>(data: T, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(data, {
    status,
    headers: privateHeaders(extraHeaders),
  });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>,
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
      },
    },
    {
      status,
      headers: privateHeaders(extraHeaders),
    },
  );
}

export function handleApiError(err: unknown) {
  if (err instanceof HttpError) {
    return jsonError(err.status, err.code, err.message);
  }

  const env = parseEnv();
  const safeMessage =
    env.NODE_ENV === 'production'
      ? 'An unexpected server error occurred.'
      : (sanitizeErrorSummary(err) ?? 'Internal server error');

  return jsonError(500, 'INTERNAL_ERROR', safeMessage);
}

export async function readJsonBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
  maxBytes = 256 * 1024,
): Promise<z.infer<T>> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes limit.`);
    }
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes limit.`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = rawText ? JSON.parse(rawText) : {};
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const issueMessage = firstIssue
      ? `${firstIssue.path.join('.') || 'body'}: ${firstIssue.message}`
      : 'Validation failed';
    throw new HttpError(400, 'VALIDATION_ERROR', issueMessage);
  }

  return result.data;
}
