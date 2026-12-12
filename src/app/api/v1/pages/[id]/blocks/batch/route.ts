import { jsonError, requireAuth } from '@/lib/auth';
import { readJsonObject } from '@/lib/http';
import { batchSaveBlocks, type BatchSaveBlocksInput } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const blocks = await batchSaveBlocks(id, body as unknown as BatchSaveBlocksInput, auth.actor);
    return Response.json({ blocks });
  } catch (err) {
    return jsonError(err);
  }
}
