import { jsonError, requireAuth } from '@/lib/auth';
import {
  isPlainObject,
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalNumber,
  readJsonObject,
} from '@/lib/http';
import { createDefaultProjectDatabaseSchema, type DatabaseSchema } from '@/lib/types';
import { createDatabaseView, createPage, listPages } from '@/lib/workspace';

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
    const isDatabase = optionalBoolean(body, 'is_database');
    const position = optionalNumber(body, 'position');
    const databaseSchema = isPlainObject(body.database_schema)
      ? (body.database_schema as unknown as DatabaseSchema)
      : isDatabase
      ? createDefaultProjectDatabaseSchema()
      : undefined;
    const properties = isPlainObject(body.properties) ? body.properties : undefined;

    const page = await createPage({
      title: title ?? undefined,
      parent_id: parentId,
      icon,
      is_template: isTemplate,
      is_database: isDatabase,
      database_schema: databaseSchema,
      properties,
      position,
      actor: auth.actor,
    });

    if (page.is_database) {
      await createDatabaseView(page.id, { name: 'Table', view_type: 'table' });
      await createDatabaseView(page.id, {
        name: 'Board',
        view_type: 'board',
        config: { group_by: 'status' },
      });
    }

    return Response.json({ page }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
