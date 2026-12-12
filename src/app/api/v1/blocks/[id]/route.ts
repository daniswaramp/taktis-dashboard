import { jsonError, requireAuth } from '@/lib/auth';
import { optionalNumber, optionalString, readJsonObject } from '@/lib/http';
import { type BlockType, type RichTextSpan } from '@/lib/types';
import { deleteBlock, updateBlock } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    const type = optionalString(body, 'type') as BlockType | undefined;
    const position = optionalNumber(body, 'position');

    const block = await updateBlock(
      id,
      {
        type,
        content: body.content,
        rich_text: body.rich_text as RichTextSpan[] | null | undefined,
        position,
      },
      undefined,
      auth.actor
    );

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
