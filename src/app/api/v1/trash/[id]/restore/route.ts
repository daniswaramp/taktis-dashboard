import { jsonError, requireAuth } from '@/lib/auth';
import { restorePage } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Restores a page (and the sub-pages trashed with it) from Trash. */
export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const page = await restorePage(id, undefined, auth.actor);
    return Response.json({ page });
  } catch (err) {
    return jsonError(err);
  }
}
