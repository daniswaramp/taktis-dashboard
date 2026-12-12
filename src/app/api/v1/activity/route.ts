import { jsonError, requireAuth } from '@/lib/auth';
import { readJsonObject } from '@/lib/http';
import { HttpError } from '@/lib/types';
import { deleteActivities, listActivity } from '@/lib/workspace';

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

export async function DELETE(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const body = await readJsonObject(req);
    if (!Array.isArray(body.ids) || !body.ids.every((id) => typeof id === 'string')) {
      throw new HttpError(400, 'ids must be an array of activity ID strings', 'VALIDATION_ERROR');
    }
    const deleted = await deleteActivities(body.ids);
    return Response.json({ ok: true, deleted });
  } catch (err) {
    return jsonError(err);
  }
}
