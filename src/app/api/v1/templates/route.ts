import { jsonError, requireAuth } from '@/lib/auth';
import { listPages } from '@/lib/workspace';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const templates = await listPages({ onlyTemplates: true });
    return Response.json({ templates });
  } catch (err) {
    return jsonError(err);
  }
}
