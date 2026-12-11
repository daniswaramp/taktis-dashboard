import { jsonError, requireAuth } from '@/lib/auth';
import { listTrash } from '@/lib/workspace';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const query = new URL(req.url).searchParams.get('query') ?? undefined;
    const items = await listTrash({ query });
    return Response.json({ items });
  } catch (err) {
    return jsonError(err);
  }
}
