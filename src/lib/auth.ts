import crypto from 'node:crypto';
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
  getSessionUser?: () => Promise<{ email?: string | null } | null>;
  isEmailAllowed?: (email: string) => Promise<boolean>;
}

/**
 * Computes the SHA-256 hex digest for an API key.
 */
export function hashApiKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/**
 * Generates a new workspace API key, its display prefix, and its SHA-256 hash.
 */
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

  // Defense-in-depth: if ALLOWED_EMAILS is configured, enforce membership in addition to DB table.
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

/**
 * Authenticates an incoming request via Bearer API key or Supabase cookie session.
 */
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

/**
 * Requires either a valid API key or an authorized human session.
 */
export async function requireAuth(req: Request, deps?: AuthDeps): Promise<AuthContext> {
  return authenticateRequest(req, deps);
}

/**
 * Requires an authorized human Supabase session; rejects Bearer API keys with 403.
 */
export async function requireSessionAuth(req: Request, deps?: AuthDeps): Promise<AuthContext> {
  const ctx = await authenticateRequest(req, deps);
  if (ctx.kind !== 'user') {
    throw new HttpError(
      403,
      'Session authentication required; API keys are not permitted',
      'FORBIDDEN'
    );
  }
  return ctx;
}

/**
 * Converts an error into a consistent JSON HTTP response.
 */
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
