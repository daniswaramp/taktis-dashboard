import { jsonError } from '@/lib/auth';
import { revokeOAuthToken } from '@/lib/oauth';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

async function parseTokenParam(req: Request): Promise<string | null> {
  const contentType = (req.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('application/json')) {
    const json = (await req.json()) as Record<string, unknown>;
    return typeof json?.token === 'string' ? json.token : null;
  }
  const raw = await req.text();
  const params = new URLSearchParams(raw);
  return params.get('token');
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request): Promise<Response> {
  try {
    const token = await parseTokenParam(req);
    if (token) {
      await revokeOAuthToken(token);
    }
    return new Response(null, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
