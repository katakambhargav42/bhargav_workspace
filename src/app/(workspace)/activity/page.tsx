import { requireAuth } from '@/server/auth/session';
import { ActivityView } from '@/features/activity/activity-view';

export const dynamic = 'force-dynamic';

export default async function ActivityPage() {
  await requireAuth();
  return <ActivityView />;
}
