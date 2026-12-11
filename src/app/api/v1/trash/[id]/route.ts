import { jsonError, requireAuth } from '@/lib/auth';
import { purgePage } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Permanently deletes a page that is in Trash. */
export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const result = await purgePage(id, undefined, auth.actor);
    return Response.json({ ok: true, deleted_permanently: true, purged_count: result.purged_count });
  } catch (err) {
    return jsonError(err);
  }
}
