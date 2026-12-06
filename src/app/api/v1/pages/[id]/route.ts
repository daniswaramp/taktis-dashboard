import { jsonError, requireAuth } from '@/lib/auth';
import {
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalNumber,
  optionalString,
  readJsonObject,
} from '@/lib/http';
import { deletePage, getPageWithBlocks, updatePage } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const result = await getPageWithBlocks(id);
    return Response.json(result);
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    const title = optionalString(body, 'title');
    const icon = optionalNullableString(body, 'icon');
    const parentId = normalizeNullableId(optionalNullableString(body, 'parent_id'));
    const isTemplate = optionalBoolean(body, 'is_template');
    const archived = optionalBoolean(body, 'archived');
    const position = optionalNumber(body, 'position');

    const page = await updatePage(id, {
      title,
      icon,
      parent_id: parentId,
      is_template: isTemplate,
      archived,
      position,
    });

    return Response.json({ page });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deletePage(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
