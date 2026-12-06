import { jsonError, requireAuth } from '@/lib/auth';
import { isPlainObject, readJsonObject } from '@/lib/http';
import type { DatabaseViewConfig, DatabaseViewType } from '@/lib/types';
import { deleteDatabaseView, updateDatabaseView } from '@/lib/workspace';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; viewId: string }> }
): Promise<Response> {
  try {
    await requireAuth(req);
    const { viewId } = await context.params;
    const body = await readJsonObject(req);
    const view = await updateDatabaseView(viewId, {
      name: typeof body.name === 'string' ? body.name : undefined,
      view_type: typeof body.view_type === 'string' ? (body.view_type as DatabaseViewType) : undefined,
      config: isPlainObject(body.config) ? (body.config as DatabaseViewConfig) : undefined,
      position: typeof body.position === 'number' ? body.position : undefined,
    });
    return Response.json({ view });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; viewId: string }> }
): Promise<Response> {
  try {
    await requireAuth(req);
    const { viewId } = await context.params;
    await deleteDatabaseView(viewId);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
