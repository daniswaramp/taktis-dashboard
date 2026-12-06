import { jsonError, requireAuth } from '@/lib/auth';
import {
  normalizeNullableId,
  optionalNullableString,
  optionalString,
  readJsonObject,
} from '@/lib/http';
import { applyTemplate } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    const rawPageId = optionalString(body, 'page_id');
    const pageId = rawPageId && rawPageId.trim() !== '' ? rawPageId.trim() : undefined;
    const parentId = normalizeNullableId(optionalNullableString(body, 'parent_id'));
    const title = optionalString(body, 'title');

    const result = await applyTemplate(id, {
      page_id: pageId,
      parent_id: parentId,
      title,
      actor: auth.actor,
    });

    return Response.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
