import { jsonError, requireAuth } from '@/lib/auth';
import { listActivity } from '@/lib/workspace';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const entityId = url.searchParams.get('entity_id') ?? undefined;
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? Number(limitParam) : undefined;
    const entries = await listActivity({ entity_id: entityId, limit });
    return Response.json({ entries });
  } catch (err) {
    return jsonError(err);
  }
}
