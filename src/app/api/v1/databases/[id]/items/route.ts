import { jsonError, requireAuth } from '@/lib/auth';
import { isPlainObject, readJsonObject, requiredNonEmptyString } from '@/lib/http';
import { HttpError, type BlockType, type DatabaseFilter, type DatabaseSort } from '@/lib/types';
import { createDatabaseItem, queryDatabaseItems } from '@/lib/workspace';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const url = new URL(req.url);
    const search = url.searchParams.get('search') ?? undefined;
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? Number(limitParam) : undefined;
    const filtersParam = url.searchParams.get('filters');
    const sortsParam = url.searchParams.get('sorts');

    let filters: DatabaseFilter[] | undefined;
    if (filtersParam) {
      try {
        filters = JSON.parse(filtersParam) as DatabaseFilter[];
      } catch {
        throw new HttpError(400, 'Invalid filters JSON', 'VALIDATION_ERROR');
      }
    }

    let sorts: DatabaseSort[] | undefined;
    if (sortsParam) {
      try {
        sorts = JSON.parse(sortsParam) as DatabaseSort[];
      } catch {
        throw new HttpError(400, 'Invalid sorts JSON', 'VALIDATION_ERROR');
      }
    }

    const result = await queryDatabaseItems(id, { filters, sorts, search, limit });
    return Response.json(result);
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const title = requiredNonEmptyString(body, 'title');
    const icon = typeof body.icon === 'string' || body.icon === null ? body.icon : undefined;
    const properties = isPlainObject(body.properties) ? body.properties : undefined;
    const blocks = Array.isArray(body.blocks)
      ? (body.blocks as Array<{ type: BlockType; content?: Record<string, unknown>; position?: number }>)
      : undefined;

    const created = await createDatabaseItem(id, {
      title,
      icon,
      properties,
      blocks,
      actor: auth.actor,
    });

    return Response.json(created, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
