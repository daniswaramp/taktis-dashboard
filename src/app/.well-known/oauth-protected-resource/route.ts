import { getPublicOrigin } from '@/lib/mcp';

const CORS_HEADERS = {
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
};

export function respondProtectedResourceMetadata(req: Request, resourcePath = '/api/mcp'): Response {
  const origin = getPublicOrigin(req);
  return Response.json(
    {
      resource: `${origin}${resourcePath}`,
      authorization_servers: [origin],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp', 'openid', 'profile', 'email', 'claudeai'],
    },
    { headers: CORS_HEADERS }
  );
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: Request): Promise<Response> {
  return respondProtectedResourceMetadata(req, '/api/mcp');
}
