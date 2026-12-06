import { jsonError, requireAuth } from '@/lib/auth';
import { searchWorkspace } from '@/lib/workspace';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const q = new URL(req.url).searchParams.get('q') ?? '';
    const result = await searchWorkspace(q);
    return Response.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
