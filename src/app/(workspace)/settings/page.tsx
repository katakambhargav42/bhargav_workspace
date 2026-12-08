import { requireAuth } from '@/server/auth/session';
import { SettingsPreferences } from '@/features/settings/settings-preferences';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requireAuth();
  return <SettingsPreferences />;
}
