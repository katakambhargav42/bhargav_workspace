import { isVercelConfigured, parseEnv } from '@/lib/env';
import { requireAuth } from '@/server/auth/session';
import { DeploymentCenter } from '@/features/deployments/deployment-center';

export const dynamic = 'force-dynamic';

export default async function DeploymentsPage() {
  await requireAuth();
  return <DeploymentCenter vercelConfigured={isVercelConfigured(parseEnv())} />;
}
