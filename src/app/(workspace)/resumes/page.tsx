import { requireAuth } from '@/server/auth/session';
import { ResumeManager } from '@/features/resumes/resume-manager';

export const dynamic = 'force-dynamic';

export default async function ResumesPage() {
  await requireAuth();
  return <ResumeManager />;
}
