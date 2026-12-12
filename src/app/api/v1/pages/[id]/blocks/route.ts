import { jsonError, requireAuth } from '@/lib/auth';
import { optionalNumber, readJsonObject, requiredNonEmptyString } from '@/lib/http';
import { HttpError, type BlockType, type RichTextSpan } from '@/lib/types';
import { addBlocks, listBlocks } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const blocks = await listBlocks(id);
    return Response.json({ blocks });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    let inputs: Array<{
      id?: string;
      type: BlockType;
      content?: unknown;
      rich_text?: RichTextSpan[] | null;
      position?: number;
    }>;
    if (body.blocks !== undefined) {
      if (!Array.isArray(body.blocks)) {
        throw new HttpError(400, 'Field "blocks" must be an array', 'VALIDATION_ERROR');
      }
      inputs = body.blocks as typeof inputs;
    } else {
      const type = requiredNonEmptyString(body, 'type') as BlockType;
      const position = optionalNumber(body, 'position');
      inputs = [
        {
          id: typeof body.id === 'string' ? body.id : undefined,
          type,
          content: body.content,
          rich_text: body.rich_text as RichTextSpan[] | null | undefined,
          position,
        },
      ];
    }

    const blocks = await addBlocks(id, inputs, auth.actor);
    return Response.json({ blocks }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
