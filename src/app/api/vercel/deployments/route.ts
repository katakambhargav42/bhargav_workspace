import { z } from 'zod';
import { assertRecentAuth, requireApiAuth } from '@/server/auth/session';
import { handleApiError, jsonOk, readJsonBody } from '@/server/security/http';
import {
  getDeploymentBuildEvents,
  listAllowedVercelDeployments,
  triggerVercelRedeploy,
} from '@/server/vercel/service';

export const dynamic = 'force-dynamic';

const redeploySchema = z.object({
  deploymentId: z.string().min(1).max(120),
  projectName: z.string().min(1).max(120),
  projectId: z.string().min(1).max(120),
});

export async function GET(request: Request) {
  try {
    await requireApiAuth(request);
    const { searchParams } = new URL(request.url);
    const deploymentId = searchParams.get('deploymentId');

    if (deploymentId) {
      const events = await getDeploymentBuildEvents(deploymentId);
      return jsonOk(events);
    }

    const result = await listAllowedVercelDeployments();
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    assertRecentAuth(owner);
    const body = await readJsonBody(request, redeploySchema);
    const result = await triggerVercelRedeploy({
      userId: owner.userId,
      ...body,
    });
    return jsonOk({ deployment: result }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
