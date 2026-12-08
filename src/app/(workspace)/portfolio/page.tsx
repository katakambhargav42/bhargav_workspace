import { requireAuth } from '@/server/auth/session';
import { PortfolioCms } from '@/features/portfolio/portfolio-cms';

export const dynamic = 'force-dynamic';

export default async function PortfolioPage() {
  await requireAuth();
  return <PortfolioCms />;
}
