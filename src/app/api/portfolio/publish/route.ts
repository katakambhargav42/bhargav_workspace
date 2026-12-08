import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { publishApprovedPortfolio, rollbackPortfolioVersion } from '@/server/portfolio/service';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';

const publishSchema = z.object({
  changeSummary: z.string().max(240).optional(),
});

const rollbackSchema = z.object({
  versionId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const body = await readJsonBody(request, publishSchema);
    const result = await publishApprovedPortfolio({
      userId: owner.userId,
      changeSummary: body.changeSummary,
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const body = await readJsonBody(request, rollbackSchema);
    const result = await rollbackPortfolioVersion({
      userId: owner.userId,
      versionId: body.versionId,
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
