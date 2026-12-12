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
import type { DatabaseSchema, PageSettings } from '@/lib/types';
import { deletePage, getPageWithBlocks, setPageFavorite, updatePage } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    // The web app opens trashed pages read-only; agents get a 404 unless they opt in.
    const includeTrashed = new URL(req.url).searchParams.get('include_trashed') === 'true';
    const result = await getPageWithBlocks(id, undefined, { includeTrashed });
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
    const coverUrl = optionalNullableString(body, 'cover_url');
    const coverPosition = optionalNumber(body, 'cover_position');
    const pageSettings = isPlainObject(body.page_settings)
      ? (body.page_settings as unknown as PageSettings)
      : undefined;
    const parentId = normalizeNullableId(optionalNullableString(body, 'parent_id'));
    const isTemplate = optionalBoolean(body, 'is_template');
    const isDatabase = optionalBoolean(body, 'is_database');
    const archived = optionalBoolean(body, 'archived');
    const position = optionalNumber(body, 'position');
    const databaseSchema = isPlainObject(body.database_schema)
      ? (body.database_schema as unknown as DatabaseSchema)
      : undefined;
    const properties = isPlainObject(body.properties) ? body.properties : undefined;

    const isFavorite = optionalBoolean(body, 'is_favorite');

    const hasPageFields =
      title !== undefined ||
      icon !== undefined ||
      coverUrl !== undefined ||
      coverPosition !== undefined ||
      pageSettings !== undefined ||
      parentId !== undefined ||
      isTemplate !== undefined ||
      isDatabase !== undefined ||
      archived !== undefined ||
      position !== undefined ||
      databaseSchema !== undefined ||
      properties !== undefined;

    let page;
    // A favorite-only request must not count as an edit, so skip updatePage (it stamps updated_by).
    if (hasPageFields || isFavorite === undefined) {
      page = await updatePage(id, {
        title,
        icon,
        cover_url: coverUrl,
        cover_position: coverPosition,
        page_settings: pageSettings,
        parent_id: parentId,
        is_template: isTemplate,
        is_database: isDatabase,
        database_schema: databaseSchema,
        properties,
        archived,
        position,
        actor: auth.actor,
      });
    }
    if (isFavorite !== undefined) {
      page = await setPageFavorite(id, isFavorite, auth.actor);
    }

    return Response.json({ page });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const result = await deletePage(id, undefined, auth.actor);
    return Response.json({
      ok: true,
      trashed: true,
      message: 'Moved to Trash. Restore it with POST /api/v1/trash/{id}/restore.',
      deleted_at: result.deleted_at,
      trashed_count: result.trashed_count,
    });
  } catch (err) {
    return jsonError(err);
  }
}
