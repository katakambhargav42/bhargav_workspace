'use client';

import * as React from 'react';
import { signIn } from 'next-auth/react';
import { AlertTriangle, Lock, ShieldCheck } from 'lucide-react';
import { WorkspaceLogo } from '@/components/brand/workspace-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface LoginCardProps {
  authConfigured: boolean;
  missingVars: string[];
  errorCode?: string;
  callbackUrl: string;
  testHarnessEnabled: boolean;
}

const ERROR_MESSAGES: Record<string, string> = {
  AccessDenied:
    'Access denied. Only the explicitly authorized owner Google account may sign in to Bhargav Workspace.',
  ConfigurationMissing:
    'Authentication is disabled because required server environment variables are not configured.',
  OAuthCallback: 'Google OAuth callback could not be verified. Check your redirect URI and client secret.',
  Default: 'Sign-in could not be completed. Please try again with the authorized Google account.',
};

export function LoginCard({
  authConfigured,
  missingVars,
  errorCode,
  callbackUrl,
  testHarnessEnabled,
}: LoginCardProps) {
  const [submitting, setSubmitting] = React.useState(false);
  const [testEmail, setTestEmail] = React.useState('');

  const errorMessage = errorCode ? (ERROR_MESSAGES[errorCode] ?? ERROR_MESSAGES.Default) : null;

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    await signIn('google', { callbackUrl });
  };

  const handleTestHarnessSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    await signIn('test-owner', { email: testEmail, callbackUrl });
    setSubmitting(false);
  };

  return (
    <Card className="w-full max-w-md border-border bg-surface shadow-lg">
      <CardHeader className="gap-3 pb-4">
        <div className="flex items-center gap-3">
          <WorkspaceLogo size={36} />
          <div>
            <CardTitle className="text-xl">Bhargav Workspace</CardTitle>
            <CardDescription>Your files. Your code. Your workspace.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive-soft px-3.5 py-3 text-sm text-destructive-foreground"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {!authConfigured ? (
          <div className="rounded-lg border border-warning/40 bg-warning-soft p-3.5 text-sm text-warning-foreground">
            <p className="font-medium">Authentication Setup Required</p>
            <p className="mt-1 text-xs">
              Workspace access fails closed until the following server environment variables are
              configured in <code className="font-mono">.env.local</code> or Vercel:
            </p>
            <ul className="mt-2 list-inside list-disc font-mono text-xs">
              {missingVars.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        ) : (
          <Button
            size="lg"
            className="w-full"
            onClick={handleGoogleSignIn}
            disabled={submitting}
          >
            <Lock className="size-4" aria-hidden="true" />
            <span>{submitting ? 'Redirecting to Google…' : 'Sign in with Google'}</span>
          </Button>
        )}

        {testHarnessEnabled && authConfigured ? (
          <form
            onSubmit={handleTestHarnessSignIn}
            className="mt-1 flex flex-col gap-2.5 rounded-lg border border-border bg-surface-subtle p-3"
          >
            <Label htmlFor="test-owner-email" className="text-xs text-muted-foreground">
              Test Harness Sign-In (isolated test environment only)
            </Label>
            <div className="flex gap-2">
              <Input
                id="test-owner-email"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="bhargav.test@example.com…"
                required
              />
              <Button type="submit" variant="secondary" disabled={submitting}>
                Sign in
              </Button>
            </div>
          </form>
        ) : null}

        <div className="flex items-start gap-2.5 rounded-lg bg-surface-subtle px-3.5 py-3 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" />
          <p>
            Single-user private command center. Access requires a verified Google email matching the
            owner allowlist. Enable Google 2-Step Verification on your account.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
