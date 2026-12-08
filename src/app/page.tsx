import { redirect } from 'next/navigation';
import { getWorkspaceSession } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export default async function RootPage() {
  const session = await getWorkspaceSession();
  if (session) {
    redirect('/dashboard');
  }
  redirect('/login');
}
