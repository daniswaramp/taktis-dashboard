import { jsonError, requireAuth } from '@/lib/auth';
import { isPlainObject, readJsonObject } from '@/lib/http';
import type { DatabaseViewConfig, DatabaseViewType } from '@/lib/types';
import { createDatabaseView, listDatabaseViews } from '@/lib/workspace';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const views = await listDatabaseViews(id);
    return Response.json({ views });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const view = await createDatabaseView(id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      view_type: typeof body.view_type === 'string' ? (body.view_type as DatabaseViewType) : undefined,
      config: isPlainObject(body.config) ? (body.config as DatabaseViewConfig) : undefined,
      position: typeof body.position === 'number' ? body.position : undefined,
    });
    return Response.json({ view }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
