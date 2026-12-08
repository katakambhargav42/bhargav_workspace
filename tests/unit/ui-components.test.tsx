import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoginCard } from '@/components/auth/login-card';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';

vi.mock('next-auth/react', () => ({
  signIn: vi.fn(),
}));

describe('UI components', () => {
  it('renders fail-closed setup warning when auth env vars are missing', () => {
    render(
      <LoginCard
        authConfigured={false}
        missingVars={['AUTH_SECRET', 'ADMIN_EMAIL']}
        callbackUrl="/dashboard"
        testHarnessEnabled={false}
      />,
    );

    expect(screen.getByText('Authentication Setup Required')).toBeInTheDocument();
    expect(screen.getByText('AUTH_SECRET')).toBeInTheDocument();
    expect(screen.getByText('ADMIN_EMAIL')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sign in with Google/i })).not.toBeInTheDocument();
  });

  it('renders explicit destructive confirmation dialog controls', () => {
    render(
      <ConfirmActionDialog
        open
        onOpenChange={() => undefined}
        title="Permanently delete file?"
        description="This action cannot be undone."
        confirmLabel="Delete Permanently"
        destructive
        onConfirm={() => undefined}
      />,
    );

    expect(screen.getByText('Permanently delete file?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Permanently' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });
});
