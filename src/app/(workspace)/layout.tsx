import { requireAuth } from '@/server/auth/session';
import { WorkspaceShell } from '@/components/layout/workspace-shell';

export const dynamic = 'force-dynamic';

export default async function WorkspaceGroupLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const owner = await requireAuth();

  return (
    <WorkspaceShell
      user={{
        email: owner.email,
        name: owner.name,
        image: owner.image,
      }}
    >
      {children}
    </WorkspaceShell>
  );
}
