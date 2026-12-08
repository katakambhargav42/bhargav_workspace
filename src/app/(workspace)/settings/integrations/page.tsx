import { requireAuth } from '@/server/auth/session';
import { IntegrationsView } from '@/features/settings/integrations-view';

export const dynamic = 'force-dynamic';

export default async function IntegrationsPage() {
  await requireAuth();
  return <IntegrationsView />;
}
