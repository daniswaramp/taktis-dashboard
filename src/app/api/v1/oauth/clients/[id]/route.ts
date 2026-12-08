import { jsonError, requireSessionAuth } from '@/lib/auth';
import { deleteOAuthClient } from '@/lib/oauth';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    await requireSessionAuth(req);
    const { id } = await context.params;
    await deleteOAuthClient(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
