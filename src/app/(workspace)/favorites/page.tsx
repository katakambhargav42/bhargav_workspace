import { Suspense } from 'react';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DriveBrowser } from '@/features/drive/drive-browser';

export const dynamic = 'force-dynamic';

export default async function FavoritesPage() {
  await requireAuth();
  const r2Configured = isR2PrivateConfigured(parseEnv());

  return (
    <Suspense>
      <DriveBrowser
        view="favorites"
        title="Favorites"
        subtitle="Starred files and quick-access records."
        r2Configured={r2Configured}
      />
    </Suspense>
  );
}
