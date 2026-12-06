import { jsonError, requireAuth } from '@/lib/auth';
import { normalizeBulkPagesPayload, readJsonBody } from '@/lib/http';
import { createPagesBulk } from '@/lib/workspace';

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const raw = await readJsonBody(req);
    const items = normalizeBulkPagesPayload(raw);

    const result = await createPagesBulk(items, auth.actor);
    return Response.json(result, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
