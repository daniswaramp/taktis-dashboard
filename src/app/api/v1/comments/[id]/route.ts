import { jsonError, requireAuth } from '@/lib/auth';
import { deleteComment, resolveComment } from '@/lib/comments';
import { optionalBoolean, readJsonObject } from '@/lib/http';
import { HttpError } from '@/lib/types';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const resolved = optionalBoolean(body, 'resolved');
    if (resolved === undefined) {
      throw new HttpError(400, 'Field "resolved" (boolean) is required', 'VALIDATION_ERROR');
    }
    const comment = await resolveComment(id, resolved);
    return Response.json({ comment });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deleteComment(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
