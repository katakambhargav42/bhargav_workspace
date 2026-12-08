import { Suspense } from 'react';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DriveBrowser } from '@/features/drive/drive-browser';

export const dynamic = 'force-dynamic';

export default async function TrashPage() {
  await requireAuth();
  const r2Configured = isR2PrivateConfigured(parseEnv());

  return (
    <Suspense>
      <DriveBrowser
        view="trash"
        title="Trash"
        subtitle="Soft-deleted files awaiting restoration or confirmed permanent deletion."
        r2Configured={r2Configured}
      />
    </Suspense>
  );
}
