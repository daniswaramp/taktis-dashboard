import { jsonError, requireAuth } from '@/lib/auth';
import { listWorkspaceMembers } from '@/lib/comments';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const members = await listWorkspaceMembers();
    return Response.json({ members });
  } catch (err) {
    return jsonError(err);
  }
}
