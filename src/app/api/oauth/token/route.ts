import { jsonError } from '@/lib/auth';
import {
  exchangeAuthorizationCode,
  exchangeClientCredentials,
  refreshOAuthToken,
} from '@/lib/oauth';
import { HttpError } from '@/lib/types';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function parseBasicAuth(req: Request): { client_id?: string; client_secret?: string } {
  const header = req.headers.get('authorization');
  if (!header || !header.toLowerCase().startsWith('basic ')) {
    return {};
  }
  const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  if (idx < 0) return {};
  return {
    client_id: decodeURIComponent(decoded.slice(0, idx)),
    client_secret: decodeURIComponent(decoded.slice(idx + 1)),
  };
}

async function parseTokenBody(req: Request): Promise<Record<string, string>> {
  const contentType = (req.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('application/json')) {
    const json = (await req.json()) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json ?? {})) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  }
  const raw = await req.text();
  const params = new URLSearchParams(raw);
  const out: Record<string, string> = {};
  params.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

export async function POST(req: Request): Promise<Response> {
  try {
    const basic = parseBasicAuth(req);
    const body = await parseTokenBody(req);
    const grantType = body.grant_type;
    const clientId = body.client_id || basic.client_id;
    const clientSecret = body.client_secret || basic.client_secret;

    if (!clientId) {
      throw new HttpError(400, 'client_id is required', 'INVALID_REQUEST');
    }

    let tokenResponse;
    if (grantType === 'authorization_code') {
      if (!body.code || !body.redirect_uri) {
        throw new HttpError(400, 'code and redirect_uri are required', 'INVALID_REQUEST');
      }
      tokenResponse = await exchangeAuthorizationCode({
        code: body.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: body.redirect_uri,
        code_verifier: body.code_verifier,
      });
    } else if (grantType === 'client_credentials') {
      if (!clientSecret) {
        throw new HttpError(401, 'client_secret is required', 'INVALID_CLIENT');
      }
      tokenResponse = await exchangeClientCredentials({
        client_id: clientId,
        client_secret: clientSecret,
        scope: body.scope,
      });
    } else if (grantType === 'refresh_token') {
      if (!body.refresh_token) {
        throw new HttpError(400, 'refresh_token is required', 'INVALID_REQUEST');
      }
      tokenResponse = await refreshOAuthToken({
        refresh_token: body.refresh_token,
        client_id: clientId,
        client_secret: clientSecret,
      });
    } else {
      throw new HttpError(400, `Unsupported grant_type: ${String(grantType)}`, 'UNSUPPORTED_GRANT_TYPE');
    }

    return Response.json(tokenResponse, {
      headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store', Pragma: 'no-cache' },
    });
  } catch (err) {
    return jsonError(err);
  }
}
