import { Suspense } from 'react';
import { isR2PrivateConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DriveBrowser } from '@/features/drive/drive-browser';

export const dynamic = 'force-dynamic';

export default async function DocumentsPage() {
  await requireAuth();
  const r2Configured = isR2PrivateConfigured(parseEnv());

  return (
    <Suspense>
      <DriveBrowser
        view="documents"
        title="Documents"
        subtitle="PDFs, Word documents, spreadsheets, presentations, and structured text files."
        r2Configured={r2Configured}
      />
    </Suspense>
  );
}
