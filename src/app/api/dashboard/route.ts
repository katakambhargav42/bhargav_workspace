import { requireApiAuth } from '@/server/auth/session';
import { getDashboardOverview } from '@/server/dashboard/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const data = await getDashboardOverview(owner.userId);
    return jsonOk(data);
  } catch (err) {
    return handleApiError(err);
  }
}
