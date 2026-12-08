import { buildAuthorizationServerMetadata } from '../oauth-authorization-server/route';

export async function GET(req: Request): Promise<Response> {
  const origin = new URL(req.url).origin;
  return Response.json(buildAuthorizationServerMetadata(origin), {
    headers: {
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
