import { handleMcpHttpPost } from '@/lib/mcp';

export async function POST(req: Request): Promise<Response> {
  return handleMcpHttpPost(req);
}

export async function GET(): Promise<Response> {
  return Response.json(
    {
      error: 'Method Not Allowed',
      info: 'Stateless Streamable HTTP MCP transport; send JSON-RPC 2.0 requests via POST.',
    },
    {
      status: 405,
      headers: { Allow: 'POST' },
    }
  );
}
