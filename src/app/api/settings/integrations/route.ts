import { requireApiAuth } from '@/server/auth/session';
import { handleApiError, jsonOk } from '@/server/security/http';
import { getIntegrationsInventory } from '@/server/settings/service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiAuth(request);
    const integrations = await getIntegrationsInventory(false);
    return jsonOk({ integrations });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    await requireApiAuth(request);
    const integrations = await getIntegrationsInventory(true);
    return jsonOk({ integrations, testedAt: new Date().toISOString() });
  } catch (err) {
    return handleApiError(err);
  }
}
