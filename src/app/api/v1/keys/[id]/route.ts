import { jsonError, requireSessionAuth } from '@/lib/auth';
import { getServiceClient } from '@/lib/supabase';
import { HttpError } from '@/lib/types';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireSessionAuth(req);
    const { id } = await context.params;
    const supabase = getServiceClient();

    const { data: existing, error: fetchError } = await supabase
      .from('api_keys')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      throw new HttpError(500, `Failed to look up API key: ${fetchError.message}`, 'DB_ERROR');
    }
    if (!existing) {
      throw new HttpError(404, 'API key not found', 'NOT_FOUND');
    }

    const { error } = await supabase.from('api_keys').delete().eq('id', id);
    if (error) {
      throw new HttpError(500, `Failed to delete API key: ${error.message}`, 'DB_ERROR');
    }

    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
