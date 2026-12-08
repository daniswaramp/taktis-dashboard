import {
  handleMcpHttpDelete,
  handleMcpHttpGet,
  handleMcpHttpOptions,
  handleMcpHttpPost,
} from '@/lib/mcp';

const METADATA_PATH = '/.well-known/oauth-protected-resource/api/mcp/gemini';

export async function POST(req: Request): Promise<Response> {
  return handleMcpHttpPost(req, {
    toolProfile: 'gemini',
    resourceMetadataPath: METADATA_PATH,
  });
}

export async function GET(req?: Request): Promise<Response> {
  return handleMcpHttpGet(req, { resourceMetadataPath: METADATA_PATH });
}

export async function DELETE(): Promise<Response> {
  return handleMcpHttpDelete();
}

export async function OPTIONS(): Promise<Response> {
  return handleMcpHttpOptions();
}
