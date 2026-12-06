import { jsonError, requireSessionAuth } from '@/lib/auth';
import { readJsonObject, requiredNonEmptyString } from '@/lib/http';
import { createOAuthClient, listOAuthClients } from '@/lib/oauth';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireSessionAuth(req);
    const clients = await listOAuthClients();
    return Response.json({ clients });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireSessionAuth(req);
    const body = await readJsonObject(req);
    const name = requiredNonEmptyString(body, 'name');
    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
      : [];
    const publicClient = body.public_client === true;

    const result = await createOAuthClient(
      {
        name,
        redirect_uris: redirectUris,
        public_client: publicClient,
      },
      auth.actor
    );

    return Response.json(result, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
