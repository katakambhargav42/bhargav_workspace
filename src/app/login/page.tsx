import { redirect } from 'next/navigation';
import { isAuthConfigured, isTestAuthHarnessEnabled, parseEnv } from '@/lib/env';
import { getWorkspaceSession } from '@/server/auth/session';
import { LoginCard } from '@/components/auth/login-card';
import { ThemeToggle } from '@/components/layout/theme-toggle';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getWorkspaceSession();
  if (session) {
    redirect('/dashboard');
  }

  const params = await searchParams;
  const env = parseEnv();
  const authState = isAuthConfigured(env);

  const safeCallback =
    params.callbackUrl && params.callbackUrl.startsWith('/') && !params.callbackUrl.startsWith('//')
      ? params.callbackUrl
      : '/dashboard';

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-12">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <LoginCard
        authConfigured={authState.configured}
        missingVars={authState.missing}
        errorCode={params.error}
        callbackUrl={safeCallback}
        testHarnessEnabled={isTestAuthHarnessEnabled(env)}
      />
      <p className="mt-6 text-center text-xs text-muted-foreground">
        Private workspace for Katakam Bhargav · Public registration is disabled
      </p>
    </div>
  );
}
