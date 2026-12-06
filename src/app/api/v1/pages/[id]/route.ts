import { jsonError, requireAuth } from '@/lib/auth';
import {
  isPlainObject,
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalNumber,
  optionalString,
  readJsonObject,
} from '@/lib/http';
import type { DatabaseSchema } from '@/lib/types';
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
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    const title = optionalString(body, 'title');
    const icon = optionalNullableString(body, 'icon');
    const parentId = normalizeNullableId(optionalNullableString(body, 'parent_id'));
    const isTemplate = optionalBoolean(body, 'is_template');
    const isDatabase = optionalBoolean(body, 'is_database');
    const archived = optionalBoolean(body, 'archived');
    const position = optionalNumber(body, 'position');
    const databaseSchema = isPlainObject(body.database_schema)
      ? (body.database_schema as unknown as DatabaseSchema)
      : undefined;
    const properties = isPlainObject(body.properties) ? body.properties : undefined;

    const page = await updatePage(id, {
      title,
      icon,
      parent_id: parentId,
      is_template: isTemplate,
      is_database: isDatabase,
      database_schema: databaseSchema,
      properties,
      archived,
      position,
      actor: auth.actor,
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
