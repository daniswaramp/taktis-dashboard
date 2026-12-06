import { jsonError, requireAuth } from '@/lib/auth';
import { isPlainObject, readJsonBody } from '@/lib/http';
import { HttpError, type BulkPageInput } from '@/lib/types';
import { createPagesBulk } from '@/lib/workspace';

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const raw = await readJsonBody(req);

    const items = Array.isArray(raw)
      ? raw
      : isPlainObject(raw) && raw.pages !== undefined
        ? raw.pages
        : null;

    if (!Array.isArray(items)) {
      throw new HttpError(
        400,
        'Request body must be an array or an object with a "pages" array',
        'VALIDATION_ERROR'
      );
    }

    const result = await createPagesBulk(items as BulkPageInput[], auth.actor);
    return Response.json(result, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
