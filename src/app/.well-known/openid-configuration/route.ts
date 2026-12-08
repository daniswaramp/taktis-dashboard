import { getPublicOrigin } from '@/lib/mcp';
import { buildAuthorizationServerMetadata } from '../oauth-authorization-server/route';

export { OPTIONS } from '../oauth-authorization-server/route';

export async function GET(req: Request): Promise<Response> {
  const origin = getPublicOrigin(req);
  return Response.json(buildAuthorizationServerMetadata(origin), {
    headers: {
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
    },
  });
}
