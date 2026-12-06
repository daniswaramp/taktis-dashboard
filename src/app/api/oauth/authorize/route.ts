import { jsonError, requireSessionAuth } from '@/lib/auth';
import { readJsonObject, requiredNonEmptyString } from '@/lib/http';
import { createAuthorizationCode } from '@/lib/oauth';

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireSessionAuth(req);
    const body = await readJsonObject(req);
    const clientId = requiredNonEmptyString(body, 'client_id');
    const redirectUri = requiredNonEmptyString(body, 'redirect_uri');
    const codeChallenge = typeof body.code_challenge === 'string' ? body.code_challenge : null;
    const codeChallengeMethod =
      typeof body.code_challenge_method === 'string' ? body.code_challenge_method : null;
    const scope = typeof body.scope === 'string' ? body.scope : 'mcp';
    const state = typeof body.state === 'string' ? body.state : null;

    const code = await createAuthorizationCode(
      {
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: codeChallengeMethod,
        scope,
      },
      auth.actor
    );

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state) {
      target.searchParams.set('state', state);
    }

    return Response.json({ redirect_to: target.toString() });
  } catch (err) {
    return jsonError(err);
  }
}
