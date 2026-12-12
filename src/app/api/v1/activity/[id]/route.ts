import { jsonError, requireAuth } from '@/lib/auth';
import { deleteActivity } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deleteActivity(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
