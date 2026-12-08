import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import {
  deletePortfolioItem,
  listPortfolioItems,
  upsertPortfolioItem,
} from '@/server/portfolio/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

export const dynamic = 'force-dynamic';

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  sectionKey: z.string().min(1).max(60),
  itemKey: z.string().min(1).max(80),
  title: z.string().min(1).max(200),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  draftPayload: z.record(z.string(), z.unknown()),
  isApprovedForPublic: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const data = await listPortfolioItems(owner.userId);
    return jsonOk(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const body = await readJsonBody(request, upsertSchema);
    const item = await upsertPortfolioItem({
      userId: owner.userId,
      ...body,
    });
    return jsonOk({ item }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return jsonOk({ error: 'id query param required' }, 400);
    }
    await deletePortfolioItem(owner.userId, id);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
