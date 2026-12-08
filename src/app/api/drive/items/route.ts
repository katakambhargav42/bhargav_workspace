import { requireApiAuth } from '@/server/auth/session';
import { listDriveItems } from '@/server/drive/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const { searchParams } = new URL(request.url);

    const viewParam = searchParams.get('view') ?? 'all';
    const view = (
      ['all', 'documents', 'favorites', 'recent', 'trash'].includes(viewParam) ? viewParam : 'all'
    ) as 'all' | 'documents' | 'favorites' | 'recent' | 'trash';

    const sortByParam = searchParams.get('sortBy') ?? 'updated';
    const sortBy = (
      ['name', 'size', 'type', 'updated'].includes(sortByParam) ? sortByParam : 'updated'
    ) as 'name' | 'size' | 'type' | 'updated';

    const sortDirParam = searchParams.get('sortDir');
    const sortDir =
      sortDirParam === 'asc' || sortDirParam === 'desc' ? sortDirParam : undefined;

    const result = await listDriveItems({
      userId: owner.userId,
      folderId: searchParams.get('folderId') || null,
      view,
      category: searchParams.get('category') || undefined,
      extension: searchParams.get('extension') || undefined,
      search: searchParams.get('q') || undefined,
      sortBy,
      sortDir,
      limit: Number(searchParams.get('limit') || 50),
      offset: Number(searchParams.get('offset') || 0),
    });

    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
