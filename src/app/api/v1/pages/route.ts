import { jsonError, requireAuth } from '@/lib/auth';
import {
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalNumber,
  readJsonObject,
} from '@/lib/http';
import { createPage, listPages } from '@/lib/workspace';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const includeArchived = searchParams.get('include_archived') === 'true';
    const onlyTemplates = searchParams.get('only_templates') === 'true';

    const pages = await listPages({ includeArchived, onlyTemplates });
    return Response.json({ pages });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const body = await readJsonObject(req);

    const title = optionalNullableString(body, 'title');
    const parentId = normalizeNullableId(optionalNullableString(body, 'parent_id'));
    const icon = optionalNullableString(body, 'icon');
    const isTemplate = optionalBoolean(body, 'is_template');
    const position = optionalNumber(body, 'position');

    const page = await createPage({
      title: title ?? undefined,
      parent_id: parentId,
      icon,
      is_template: isTemplate,
      position,
      actor: auth.actor,
    });

    return Response.json({ page }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
