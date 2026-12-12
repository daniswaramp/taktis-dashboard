import { jsonError, requireAuth } from '@/lib/auth';
import { duplicatePage } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const result = await duplicatePage(id, auth.actor);
    return Response.json(result, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
