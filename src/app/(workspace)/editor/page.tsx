import { Suspense } from 'react';
import { isGitHubConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { MonacoStudio } from '@/features/editor/monaco-studio';

export const dynamic = 'force-dynamic';

export default async function EditorPage() {
  await requireAuth();
  return (
    <Suspense>
      <MonacoStudio githubConfigured={isGitHubConfigured(parseEnv())} />
    </Suspense>
  );
}
