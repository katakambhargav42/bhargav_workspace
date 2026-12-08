import { Suspense } from 'react';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DriveBrowser } from '@/features/drive/drive-browser';

export const dynamic = 'force-dynamic';

export default async function DriveFolderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAuth();
  const { id } = await params;
  const r2Configured = isR2PrivateConfigured(parseEnv());

  return (
    <Suspense>
      <DriveBrowser
        view="all"
        folderId={id}
        title="Folder Contents"
        subtitle="Browse nested folders and private files."
        r2Configured={r2Configured}
      />
    </Suspense>
  );
}
