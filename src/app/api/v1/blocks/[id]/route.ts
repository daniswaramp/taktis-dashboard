import { jsonError, requireAuth } from '@/lib/auth';
import { optionalNumber, optionalString, readJsonObject } from '@/lib/http';
import { type BlockType } from '@/lib/types';
import { deleteBlock, updateBlock } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    const type = optionalString(body, 'type') as BlockType | undefined;
    const position = optionalNumber(body, 'position');

    const block = await updateBlock(id, {
      type,
      content: body.content,
      position,
    });

    return Response.json({ block });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deleteBlock(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
