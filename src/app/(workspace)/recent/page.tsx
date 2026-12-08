import { Suspense } from 'react';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DriveBrowser } from '@/features/drive/drive-browser';

export const dynamic = 'force-dynamic';

export default async function RecentPage() {
  await requireAuth();
  const r2Configured = isR2PrivateConfigured(parseEnv());

  return (
    <Suspense>
      <DriveBrowser
        view="recent"
        title="Recent Files"
        subtitle="Most recently uploaded or modified files across your vault."
        r2Configured={r2Configured}
      />
    </Suspense>
  );
}
