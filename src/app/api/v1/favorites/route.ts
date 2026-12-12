import { jsonError, requireAuth } from '@/lib/auth';
import { listFavoritePages } from '@/lib/workspace';

/** Lists the workspace's favorite pages (starred in the sidebar), oldest favorite first. */
export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const pages = await listFavoritePages();
    return Response.json({ pages });
  } catch (err) {
    return jsonError(err);
  }
}
