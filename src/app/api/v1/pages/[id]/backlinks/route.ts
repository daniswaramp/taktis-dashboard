import { jsonError, requireAuth } from '@/lib/auth';
import { listBacklinks } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const backlinks = await listBacklinks(id);
    return Response.json({ backlinks });
  } catch (err) {
    return jsonError(err);
  }
}
