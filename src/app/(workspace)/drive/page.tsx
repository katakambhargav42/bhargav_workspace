import { Suspense } from 'react';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DriveBrowser } from '@/features/drive/drive-browser';

export const dynamic = 'force-dynamic';

export default async function DrivePage() {
  await requireAuth();
  const r2Configured = isR2PrivateConfigured(parseEnv());

  return (
    <Suspense>
      <DriveBrowser
        view="all"
        title="Cloud Drive"
        subtitle="Private Cloudflare R2 personal vault with direct presigned uploads and version history."
        r2Configured={r2Configured}
      />
    </Suspense>
  );
}
