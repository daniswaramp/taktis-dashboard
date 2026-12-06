import { generateApiKey, jsonError, requireSessionAuth } from '@/lib/auth';
import { readJsonObject, requiredNonEmptyString } from '@/lib/http';
import { getServiceClient } from '@/lib/supabase';
import { HttpError } from '@/lib/types';

const KEY_PUBLIC_COLUMNS = 'id, name, key_prefix, created_by, last_used_at, created_at';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireSessionAuth(req);
    const supabase = getServiceClient();

    const { data, error } = await supabase
      .from('api_keys')
      .select(KEY_PUBLIC_COLUMNS)
      .order('created_at', { ascending: false });

    if (error) {
      throw new HttpError(500, `Failed to list API keys: ${error.message}`, 'DB_ERROR');
    }

    return Response.json({ keys: data ?? [] });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireSessionAuth(req);
    const body = await readJsonObject(req);
    const name = requiredNonEmptyString(body, 'name');

    const { raw, prefix, hash } = generateApiKey();
    const supabase = getServiceClient();

    const { data, error } = await supabase
      .from('api_keys')
      .insert({
        name,
        key_prefix: prefix,
        key_hash: hash,
        created_by: auth.actor,
      })
      .select(KEY_PUBLIC_COLUMNS)
      .single();

    if (error) {
      throw new HttpError(500, `Failed to create API key: ${error.message}`, 'DB_ERROR');
    }

    return Response.json({ key: data, raw }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
