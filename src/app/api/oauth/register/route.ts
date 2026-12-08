import { jsonError } from '@/lib/auth';
import { readJsonObject } from '@/lib/http';
import { createOAuthClient } from '@/lib/oauth';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request): Promise<Response> {
  try {
    const body = await readJsonObject(req);
    const name = typeof body.client_name === 'string' ? body.client_name : 'MCP Client';
    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
      : [];
    const grantTypes = Array.isArray(body.grant_types)
      ? body.grant_types.filter((g): g is string => typeof g === 'string')
      : ['authorization_code', 'refresh_token'];
    const authMethod =
      typeof body.token_endpoint_auth_method === 'string'
        ? body.token_endpoint_auth_method
        : 'client_secret_post';

    const { client, client_secret } = await createOAuthClient(
      {
        name,
        redirect_uris: redirectUris,
        grant_types: grantTypes,
        public_client: authMethod === 'none',
      },
      'dcr'
    );

    return Response.json(
      {
        client_id: client.client_id,
        ...(client_secret ? { client_secret } : {}),
        client_name: client.name,
        redirect_uris: client.redirect_uris,
        grant_types: client.grant_types,
        token_endpoint_auth_method: authMethod,
      },
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err) {
    return jsonError(err);
  }
}
