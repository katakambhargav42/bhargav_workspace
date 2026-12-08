import { requireAuth } from '@/server/auth/session';
import { DashboardView } from '@/features/dashboard/dashboard-view';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  await requireAuth();
  return <DashboardView />;
}
