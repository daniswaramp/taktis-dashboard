import { respondProtectedResourceMetadata } from '../../../route';

export { OPTIONS } from '../../../route';

export async function GET(req: Request): Promise<Response> {
  return respondProtectedResourceMetadata(req, '/api/mcp/gemini');
}
