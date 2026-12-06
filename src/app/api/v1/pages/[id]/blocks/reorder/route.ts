import { jsonError, requireAuth } from '@/lib/auth';
import { readJsonObject } from '@/lib/http';
import { HttpError } from '@/lib/types';
import { reorderBlocks } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    if (
      !Array.isArray(body.ordered_block_ids) ||
      body.ordered_block_ids.some((item) => typeof item !== 'string')
    ) {
      throw new HttpError(
        400,
        'Field "ordered_block_ids" must be an array of strings',
        'VALIDATION_ERROR'
      );
    }

    const blocks = await reorderBlocks(id, body.ordered_block_ids);
    return Response.json({ blocks });
  } catch (err) {
    return jsonError(err);
  }
}
