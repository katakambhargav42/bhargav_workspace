import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { createCertificate, listCertificates } from '@/server/certificates/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const createCertificateSchema = z.object({
  title: z.string().min(1).max(200),
  category: z.string().min(1).max(80),
  issuingOrganization: z.string().min(1).max(160),
  issueDate: z.string().min(4).max(32),
  expirationDate: z.string().max(32).nullable().optional(),
  credentialId: z.string().max(120).nullable().optional(),
  credentialUrl: z.string().url().max(400).nullable().optional().or(z.literal('')),
  fileId: z.string().uuid().nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  tags: z.array(z.string().min(1).max(40)).max(15).optional(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const { searchParams } = new URL(request.url);
    const items = await listCertificates({
      userId: owner.userId,
      category: searchParams.get('category') || undefined,
      search: searchParams.get('q') || undefined,
      favoritesOnly: searchParams.get('favorites') === 'true',
      publishedOnly: searchParams.get('published') === 'true',
    });
    return jsonOk({ items });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const body = await readJsonBody(request, createCertificateSchema);
    const certificate = await createCertificate({
      userId: owner.userId,
      ...body,
      credentialUrl: body.credentialUrl ? body.credentialUrl : null,
    });
    return jsonOk({ certificate }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
