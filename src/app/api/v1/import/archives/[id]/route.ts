import { jsonError, requireAuth } from '@/lib/auth';
import { isPlainObject, readJsonObject } from '@/lib/http';
import { deleteImportArchive, updateImportArchiveStatus } from '@/lib/import-archives';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const status = typeof body.status === 'string' ? body.status : undefined;
    const summary = isPlainObject(body.summary) ? body.summary : undefined;
    const archive = await updateImportArchiveStatus(id, { status, summary });
    return Response.json({ archive });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deleteImportArchive(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
