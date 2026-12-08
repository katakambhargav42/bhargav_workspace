import { requireAuth } from '@/server/auth/session';
import { SecurityCenter } from '@/features/settings/security-center';

export const dynamic = 'force-dynamic';

export default async function SecuritySettingsPage() {
  await requireAuth();
  return <SecurityCenter />;
}
