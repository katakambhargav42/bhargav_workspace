import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import {
  deleteCertificate,
  setCertificatePublished,
  updateCertificate,
} from '@/server/certificates/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const patchCertificateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  category: z.string().min(1).max(80).optional(),
  issuingOrganization: z.string().min(1).max(160).optional(),
  issueDate: z.string().min(4).max(32).optional(),
  expirationDate: z.string().max(32).nullable().optional(),
  credentialId: z.string().max(120).nullable().optional(),
  credentialUrl: z.string().url().max(400).nullable().optional().or(z.literal('')),
  fileId: z.string().uuid().nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  tags: z.array(z.string().min(1).max(40)).max(15).optional(),
  isFavorite: z.boolean().optional(),
  isPublished: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    const { id } = await context.params;
    const body = await readJsonBody(request, patchCertificateSchema);

    if (body.isPublished !== undefined) {
      assertRecentAuth(owner);
      const certificate = await setCertificatePublished({
        userId: owner.userId,
        certificateId: id,
        publish: body.isPublished,
      });
      return jsonOk({ certificate });
    }

    const certificate = await updateCertificate({
      userId: owner.userId,
      certificateId: id,
      ...body,
      credentialUrl: body.credentialUrl === '' ? null : body.credentialUrl,
    });
    return jsonOk({ certificate });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const { id } = await context.params;
    await deleteCertificate(owner.userId, id);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
