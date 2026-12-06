import { jsonError, requireAuth } from '@/lib/auth';
import { readJsonObject } from '@/lib/http';
import { updatePageProperties } from '@/lib/workspace';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const page = await updatePageProperties(id, body, auth.actor);
    return Response.json({ page });
  } catch (err) {
    return jsonError(err);
  }
}
