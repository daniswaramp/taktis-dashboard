import {
  handleMcpHttpDelete,
  handleMcpHttpGet,
  handleMcpHttpOptions,
  handleMcpHttpPost,
} from '@/lib/mcp';

export async function POST(req: Request): Promise<Response> {
  return handleMcpHttpPost(req);
}

export async function GET(req?: Request): Promise<Response> {
  return handleMcpHttpGet(req);
}

export async function DELETE(): Promise<Response> {
  return handleMcpHttpDelete();
}

export async function OPTIONS(): Promise<Response> {
  return handleMcpHttpOptions();
}
