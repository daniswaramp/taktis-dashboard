import crypto from 'node:crypto';
import { verifyOAuthAccessToken, type OAuthTokenLookup } from './oauth';
import { getServiceClient, getSessionClient } from './supabase';
import { HttpError, type AuthContext } from './types';

export interface ApiKeyLookupResult {
  id: string;
  name: string;
  created_by: string | null;
}

export interface AuthDeps {
  findApiKeyByHash?: (hash: string) => Promise<ApiKeyLookupResult | null>;
  touchApiKeyLastUsed?: (id: string) => Promise<void>;
  verifyOAuthToken?: (rawToken: string) => Promise<OAuthTokenLookup | null>;
  getSessionUser?: () => Promise<{ email?: string | null } | null>;
  isEmailAllowed?: (email: string) => Promise<boolean>;
}

export function hashApiKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateApiKey(): { raw: string; prefix: string; hash: string } {
  const raw = `sb_${crypto.randomBytes(24).toString('hex')}`;
  const prefix = raw.slice(0, 10);
  const hash = hashApiKey(raw);
  return { raw, prefix, hash };
}

async function defaultFindApiKeyByHash(hash: string): Promise<ApiKeyLookupResult | null> {
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('api_keys')
    .select('id, name, created_by')
    .eq('key_hash', hash)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, 'Failed to verify API key', 'INTERNAL_ERROR');
  }

  return data;
}

async function defaultTouchApiKeyLastUsed(id: string): Promise<void> {
  const supabase = getServiceClient();
  await supabase
    .from('api_keys')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', id);
}

async function defaultGetSessionUser(): Promise<{ email?: string | null } | null> {
  const supabase = await getSessionClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    return null;
  }
  return data.user;
}

const ALLOWED_EMAIL_CACHE_TTL_MS = 60_000;
const allowedEmailCache = new Map<string, number>();

async function defaultIsEmailAllowed(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  const envAllowlist = (process.env.ALLOWED_EMAILS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  if (envAllowlist.length > 0 && !envAllowlist.includes(normalized)) {
    return false;
  }

  const cachedUntil = allowedEmailCache.get(normalized);
  if (cachedUntil && Date.now() < cachedUntil) {
    return true;
  }

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('allowed_emails')
    .select('email')
    .eq('email', normalized)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, 'Failed to check workspace allowlist', 'INTERNAL_ERROR');
  }

  if (data) {
    if (allowedEmailCache.size >= 100) {
      allowedEmailCache.clear();
    }
    allowedEmailCache.set(normalized, Date.now() + ALLOWED_EMAIL_CACHE_TTL_MS);
    return true;
  }

  allowedEmailCache.delete(normalized);
  return false;
}

export async function authenticateRequest(
  req: Request,
  deps: AuthDeps = {}
): Promise<AuthContext> {
  const authHeader = req.headers.get('authorization');

  if (authHeader && authHeader.trim() !== '') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new HttpError(401, 'Unsupported authorization scheme', 'UNAUTHORIZED');
    }

    const token = match[1].trim();
    if (!token) {
      throw new HttpError(401, 'Invalid Authorization header', 'UNAUTHORIZED');
    }

    if (token.startsWith('sbo_')) {
      const verifyOAuth = deps.verifyOAuthToken ?? ((raw) => verifyOAuthAccessToken(raw));
      const oauth = await verifyOAuth(token);
      if (!oauth) {
        throw new HttpError(401, 'Invalid or expired OAuth token', 'INVALID_OAUTH_TOKEN');
      }
      const label = oauth.client_name || oauth.client_id;
      const actor = oauth.user_email ? `${label} (${oauth.user_email})` : label;
      return {
        kind: 'oauth',
        actor,
        clientId: oauth.client_id,
      };
    }

    const hash = hashApiKey(token);
    const findByHash = deps.findApiKeyByHash ?? defaultFindApiKeyByHash;
    const record = await findByHash(hash);
    if (!record) {
      throw new HttpError(401, 'Invalid API key', 'INVALID_API_KEY');
    }

    const touchLastUsed = deps.touchApiKeyLastUsed ?? defaultTouchApiKeyLastUsed;
    try {
      await touchLastUsed(record.id);
    } catch {
      // Best-effort timestamp update; do not fail authenticated requests if it fails.
    }

    return {
      kind: 'api_key',
      actor: record.name || `key:${record.id}`,
      keyId: record.id,
    };
  }

  const getSessionUser = deps.getSessionUser ?? defaultGetSessionUser;
  const user = await getSessionUser();
  const email = user?.email?.trim().toLowerCase();

  if (!email) {
    throw new HttpError(401, 'Authentication required', 'UNAUTHORIZED');
  }

  const checkAllowed = deps.isEmailAllowed ?? defaultIsEmailAllowed;
  const allowed = await checkAllowed(email);
  if (!allowed) {
    throw new HttpError(403, 'Email is not authorized for this workspace', 'FORBIDDEN');
  }

  return {
    kind: 'user',
    actor: email,
  };
}

export async function requireAuth(req: Request, deps?: AuthDeps): Promise<AuthContext> {
  return authenticateRequest(req, deps);
}

export async function requireSessionAuth(req: Request, deps?: AuthDeps): Promise<AuthContext> {
  const ctx = await authenticateRequest(req, deps);
  if (ctx.kind !== 'user') {
    throw new HttpError(
      403,
      'Session authentication required; Bearer tokens are not permitted',
      'FORBIDDEN'
    );
  }
  return ctx;
}

export function jsonError(err: unknown): Response {
  if (err instanceof HttpError) {
    return Response.json(
      { error: err.message, code: err.code },
      { status: err.status }
    );
  }

  console.error(err);
  return Response.json({ error: 'Internal server error' }, { status: 500 });
}
