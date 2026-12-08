import { requireAuth } from '@/server/auth/session';
import { CertificateVault } from '@/features/certificates/certificate-vault';

export const dynamic = 'force-dynamic';

export default async function CertificatesPage() {
  await requireAuth();
  return <CertificateVault />;
}
