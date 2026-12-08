import crypto from 'node:crypto';
import { getServiceClient } from './supabase';
import { HttpError, type OAuthClientRecord } from './types';

export interface OAuthClientRow {
  id: string;
  client_id: string;
  client_secret_hash: string | null;
  name: string;
  redirect_uris: string[];
  grant_types: string[];
  scopes: string[];
  created_by: string | null;
  created_at: string;
}

export interface OAuthCodeRow {
  code_hash: string;
  client_id: string;
  user_email: string;
  redirect_uri: string;
  code_challenge: string | null;
  code_challenge_method: string | null;
  scope: string | null;
  expires_at: string;
  used_at: string | null;
}

export interface OAuthTokenRow {
  id: string;
  token_hash: string;
  refresh_token_hash: string | null;
  client_id: string;
  user_email: string | null;
  scope: string | null;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface OAuthTokenLookup {
  id: string;
  client_id: string;
  client_name: string | null;
  user_email: string | null;
  scope: string | null;
}

export interface OAuthStore {
  findClientByClientId(clientId: string): Promise<OAuthClientRow | null>;
  listClients(): Promise<OAuthClientRecord[]>;
  insertClient(row: Omit<OAuthClientRow, 'id' | 'created_at'>): Promise<OAuthClientRecord>;
  deleteClientById(id: string): Promise<boolean>;
  insertCode(row: OAuthCodeRow): Promise<void>;
  findCodeByHash(codeHash: string): Promise<OAuthCodeRow | null>;
  markCodeUsed(codeHash: string): Promise<void>;
  insertToken(row: Omit<OAuthTokenRow, 'id' | 'created_at' | 'last_used_at' | 'revoked_at'>): Promise<OAuthTokenRow>;
  findTokenByHash(tokenHash: string): Promise<OAuthTokenRow | null>;
  findTokenByRefreshHash(refreshHash: string): Promise<OAuthTokenRow | null>;
  revokeTokenById(id: string): Promise<void>;
  touchTokenLastUsed(id: string): Promise<void>;
}

export function hashOAuthSecret(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!codeVerifier || !codeChallenge) return false;
  const computed = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  const a = Buffer.from(computed);
  const b = Buffer.from(codeChallenge);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex);
  const b = Buffer.from(bHex);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createDefaultStore(): OAuthStore {
  const supabase = getServiceClient();
  return {
    async findClientByClientId(clientId) {
      const { data, error } = await supabase
        .from('oauth_clients')
        .select('*')
        .eq('client_id', clientId)
        .maybeSingle();
      if (error) throw new HttpError(500, 'Failed to lookup OAuth client', 'DB_ERROR');
      return (data as OAuthClientRow | null) ?? null;
    },
    async listClients() {
      const { data, error } = await supabase
        .from('oauth_clients')
        .select('id, client_id, name, redirect_uris, grant_types, scopes, created_by, created_at')
        .order('created_at', { ascending: false });
      if (error) throw new HttpError(500, `Failed to list OAuth clients: ${error.message}`, 'DB_ERROR');
      return (data ?? []) as OAuthClientRecord[];
    },
    async insertClient(row) {
      const { data, error } = await supabase
        .from('oauth_clients')
        .insert(row)
        .select('id, client_id, name, redirect_uris, grant_types, scopes, created_by, created_at')
        .single();
      if (error || !data) throw new HttpError(500, `Failed to create OAuth client: ${error?.message ?? 'unknown error'}`, 'DB_ERROR');
      return data as OAuthClientRecord;
    },
    async deleteClientById(id) {
      const { data, error } = await supabase
        .from('oauth_clients')
        .delete()
        .eq('id', id)
        .select('id');
      if (error) throw new HttpError(500, 'Failed to delete OAuth client', 'DB_ERROR');
      return Array.isArray(data) && data.length > 0;
    },
    async insertCode(row) {
      const { error } = await supabase.from('oauth_codes').insert(row);
      if (error) throw new HttpError(500, 'Failed to store authorization code', 'DB_ERROR');
    },
    async findCodeByHash(codeHash) {
      const { data, error } = await supabase
        .from('oauth_codes')
        .select('*')
        .eq('code_hash', codeHash)
        .maybeSingle();
      if (error) throw new HttpError(500, 'Failed to lookup authorization code', 'DB_ERROR');
      return (data as OAuthCodeRow | null) ?? null;
    },
    async markCodeUsed(codeHash) {
      const { error } = await supabase
        .from('oauth_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('code_hash', codeHash);
      if (error) throw new HttpError(500, 'Failed to mark authorization code used', 'DB_ERROR');
    },
    async insertToken(row) {
      const { data, error } = await supabase
        .from('oauth_tokens')
        .insert(row)
        .select('*')
        .single();
      if (error || !data) throw new HttpError(500, 'Failed to store OAuth token', 'DB_ERROR');
      return data as OAuthTokenRow;
    },
    async findTokenByHash(tokenHash) {
      const { data, error } = await supabase
        .from('oauth_tokens')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();
      if (error) throw new HttpError(500, 'Failed to lookup OAuth token', 'DB_ERROR');
      return (data as OAuthTokenRow | null) ?? null;
    },
    async findTokenByRefreshHash(refreshHash) {
      const { data, error } = await supabase
        .from('oauth_tokens')
        .select('*')
        .eq('refresh_token_hash', refreshHash)
        .maybeSingle();
      if (error) throw new HttpError(500, 'Failed to lookup refresh token', 'DB_ERROR');
      return (data as OAuthTokenRow | null) ?? null;
    },
    async revokeTokenById(id) {
      const { error } = await supabase
        .from('oauth_tokens')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw new HttpError(500, 'Failed to revoke OAuth token', 'DB_ERROR');
    },
    async touchTokenLastUsed(id) {
      await supabase
        .from('oauth_tokens')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', id);
    },
  };
}

export interface CreateOAuthClientInput {
  name: string;
  redirect_uris?: string[];
  grant_types?: string[];
  scopes?: string[];
  public_client?: boolean;
}

export async function createOAuthClient(
  input: CreateOAuthClientInput,
  actor: string | null,
  store: OAuthStore = createDefaultStore()
): Promise<{ client: OAuthClientRecord; client_secret: string | null }> {
  const name = (input.name ?? '').trim();
  if (!name) {
    throw new HttpError(400, 'OAuth client name is required', 'VALIDATION_ERROR');
  }

  const redirectUris = (input.redirect_uris ?? []).map((u) => u.trim()).filter(Boolean);
  for (const uri of redirectUris) {
    try {
      new URL(uri);
    } catch {
      throw new HttpError(400, `Invalid redirect_uri: ${uri}`, 'VALIDATION_ERROR');
    }
  }

  const grantTypes =
    input.grant_types && input.grant_types.length > 0
      ? input.grant_types
      : ['authorization_code', 'client_credentials', 'refresh_token'];

  const scopes = input.scopes && input.scopes.length > 0 ? input.scopes : ['mcp'];

  const clientId = `mcp_${crypto.randomBytes(12).toString('hex')}`;
  const isPublic = Boolean(input.public_client);
  const clientSecret = isPublic ? null : `mcps_${crypto.randomBytes(24).toString('hex')}`;
  const clientSecretHash = clientSecret ? hashOAuthSecret(clientSecret) : null;

  const client = await store.insertClient({
    client_id: clientId,
    client_secret_hash: clientSecretHash,
    name,
    redirect_uris: redirectUris,
    grant_types: grantTypes,
    scopes,
    created_by: actor,
  });

  return { client, client_secret: clientSecret };
}

export async function listOAuthClients(
  store: OAuthStore = createDefaultStore()
): Promise<OAuthClientRecord[]> {
  return store.listClients();
}

export async function deleteOAuthClient(
  id: string,
  store: OAuthStore = createDefaultStore()
): Promise<void> {
  const deleted = await store.deleteClientById(id);
  if (!deleted) {
    throw new HttpError(404, 'OAuth client not found', 'NOT_FOUND');
  }
}

export function matchesRedirectUri(registeredUri: string, requestedUri: string): boolean {
  if (registeredUri === requestedUri) return true;

  // Support RFC 8252 ephemeral ports for localhost / 127.0.0.1 wildcards (e.g. Antigravity / CLI OAuth).
  if (registeredUri.startsWith('http://localhost') || registeredUri.startsWith('http://127.0.0.1')) {
    try {
      const regNormalized = registeredUri.replace('://localhost:*', '://localhost').replace('://127.0.0.1:*', '://127.0.0.1');
      const regUrl = new URL(regNormalized.endsWith('/*') ? regNormalized.slice(0, -1) : regNormalized);
      const reqUrl = new URL(requestedUri);
      const sameLoopbackHost =
        reqUrl.protocol === 'http:' &&
        (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1') &&
        regUrl.hostname === reqUrl.hostname;
      if (sameLoopbackHost) {
        if (regNormalized.endsWith('/')) {
          return reqUrl.pathname.startsWith(regUrl.pathname);
        }
        return reqUrl.pathname === regUrl.pathname || registeredUri.includes('*');
      }
    } catch {
      // Fall through to standard wildcard match.
    }
  }

  if (!registeredUri.endsWith('/*')) return false;
  try {
    const regUrl = new URL(registeredUri.slice(0, -1));
    const reqUrl = new URL(requestedUri);
    return regUrl.origin === reqUrl.origin && reqUrl.pathname.startsWith(regUrl.pathname);
  } catch {
    return false;
  }
}

export async function createAuthorizationCode(
  input: {
    client_id: string;
    redirect_uri: string;
    code_challenge?: string | null;
    code_challenge_method?: string | null;
    scope?: string | null;
  },
  userEmail: string,
  store: OAuthStore = createDefaultStore()
): Promise<string> {
  const client = await store.findClientByClientId(input.client_id);
  if (!client) {
    throw new HttpError(400, 'Unknown client_id', 'INVALID_CLIENT');
  }
  if (!client.grant_types.includes('authorization_code')) {
    throw new HttpError(400, 'Client is not authorized for authorization_code grant', 'UNAUTHORIZED_CLIENT');
  }
  if (
    client.redirect_uris.length > 0 &&
    !client.redirect_uris.some((pattern) => matchesRedirectUri(pattern, input.redirect_uri))
  ) {
    throw new HttpError(400, 'redirect_uri does not match registered URIs', 'INVALID_REQUEST');
  }

  const rawCode = `mcpc_${crypto.randomBytes(24).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  await store.insertCode({
    code_hash: hashOAuthSecret(rawCode),
    client_id: client.client_id,
    user_email: userEmail.toLowerCase(),
    redirect_uri: input.redirect_uri,
    code_challenge: input.code_challenge ?? null,
    code_challenge_method: input.code_challenge_method ?? (input.code_challenge ? 'S256' : null),
    scope: input.scope ?? 'mcp',
    expires_at: expiresAt,
    used_at: null,
  });

  return rawCode;
}

export interface IssuedTokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token?: string;
  scope: string;
}

async function issueTokenPair(
  client: OAuthClientRow,
  userEmail: string | null,
  scope: string,
  includeRefresh: boolean,
  store: OAuthStore
): Promise<IssuedTokenResponse> {
  const accessToken = `sbo_${crypto.randomBytes(24).toString('hex')}`;
  const refreshToken = includeRefresh ? `sbr_${crypto.randomBytes(24).toString('hex')}` : undefined;
  const expiresIn = 3600;
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  await store.insertToken({
    token_hash: hashOAuthSecret(accessToken),
    refresh_token_hash: refreshToken ? hashOAuthSecret(refreshToken) : null,
    client_id: client.client_id,
    user_email: userEmail,
    scope,
    expires_at: expiresAt,
  });

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: expiresIn,
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
    scope,
  };
}

function assertClientSecret(client: OAuthClientRow, clientSecret?: string | null): void {
  if (!client.client_secret_hash) {
    return;
  }
  if (!clientSecret) {
    throw new HttpError(401, 'client_secret is required for this client', 'INVALID_CLIENT');
  }
  const providedHash = hashOAuthSecret(clientSecret);
  if (!timingSafeHexEqual(providedHash, client.client_secret_hash)) {
    throw new HttpError(401, 'Invalid client_secret', 'INVALID_CLIENT');
  }
}

export async function exchangeAuthorizationCode(
  input: {
    code: string;
    client_id: string;
    client_secret?: string | null;
    redirect_uri: string;
    code_verifier?: string | null;
  },
  store: OAuthStore = createDefaultStore()
): Promise<IssuedTokenResponse> {
  const client = await store.findClientByClientId(input.client_id);
  if (!client) {
    throw new HttpError(401, 'Unknown client_id', 'INVALID_CLIENT');
  }
  assertClientSecret(client, input.client_secret);

  const codeHash = hashOAuthSecret(input.code);
  const codeRow = await store.findCodeByHash(codeHash);
  if (!codeRow || codeRow.client_id !== client.client_id) {
    throw new HttpError(400, 'Invalid authorization code', 'INVALID_GRANT');
  }
  if (codeRow.used_at) {
    throw new HttpError(400, 'Authorization code has already been used', 'INVALID_GRANT');
  }
  if (Date.parse(codeRow.expires_at) <= Date.now()) {
    throw new HttpError(400, 'Authorization code has expired', 'INVALID_GRANT');
  }
  if (codeRow.redirect_uri !== input.redirect_uri) {
    throw new HttpError(400, 'redirect_uri mismatch', 'INVALID_GRANT');
  }

  if (codeRow.code_challenge) {
    if (codeRow.code_challenge_method && codeRow.code_challenge_method !== 'S256') {
      throw new HttpError(400, 'Unsupported code_challenge_method', 'INVALID_REQUEST');
    }
    if (!input.code_verifier || !verifyPkceS256(input.code_verifier, codeRow.code_challenge)) {
      throw new HttpError(400, 'Invalid PKCE code_verifier', 'INVALID_GRANT');
    }
  } else if (!client.client_secret_hash) {
    throw new HttpError(400, 'Public clients must use PKCE', 'INVALID_REQUEST');
  }

  await store.markCodeUsed(codeHash);
  return issueTokenPair(
    client,
    codeRow.user_email,
    codeRow.scope || 'mcp',
    client.grant_types.includes('refresh_token'),
    store
  );
}

export async function exchangeClientCredentials(
  input: {
    client_id: string;
    client_secret: string;
    scope?: string | null;
  },
  store: OAuthStore = createDefaultStore()
): Promise<IssuedTokenResponse> {
  const client = await store.findClientByClientId(input.client_id);
  if (!client || !client.client_secret_hash) {
    throw new HttpError(401, 'Invalid client credentials', 'INVALID_CLIENT');
  }
  if (!client.grant_types.includes('client_credentials')) {
    throw new HttpError(400, 'Client is not authorized for client_credentials grant', 'UNAUTHORIZED_CLIENT');
  }
  assertClientSecret(client, input.client_secret);

  return issueTokenPair(
    client,
    client.created_by,
    input.scope || client.scopes.join(' ') || 'mcp',
    false,
    store
  );
}

export async function refreshOAuthToken(
  input: {
    refresh_token: string;
    client_id: string;
    client_secret?: string | null;
  },
  store: OAuthStore = createDefaultStore()
): Promise<IssuedTokenResponse> {
  const client = await store.findClientByClientId(input.client_id);
  if (!client) {
    throw new HttpError(401, 'Unknown client_id', 'INVALID_CLIENT');
  }
  assertClientSecret(client, input.client_secret);

  const tokenRow = await store.findTokenByRefreshHash(hashOAuthSecret(input.refresh_token));
  if (!tokenRow || tokenRow.client_id !== client.client_id || tokenRow.revoked_at) {
    throw new HttpError(400, 'Invalid or revoked refresh_token', 'INVALID_GRANT');
  }

  await store.revokeTokenById(tokenRow.id);
  return issueTokenPair(client, tokenRow.user_email, tokenRow.scope || 'mcp', true, store);
}

export async function verifyOAuthAccessToken(
  rawToken: string,
  store: OAuthStore = createDefaultStore()
): Promise<OAuthTokenLookup | null> {
  const tokenRow = await store.findTokenByHash(hashOAuthSecret(rawToken));
  if (!tokenRow || tokenRow.revoked_at) {
    return null;
  }
  if (Date.parse(tokenRow.expires_at) <= Date.now()) {
    return null;
  }

  const client = await store.findClientByClientId(tokenRow.client_id);
  try {
    await store.touchTokenLastUsed(tokenRow.id);
  } catch {
    // Best-effort timestamp update.
  }

  return {
    id: tokenRow.id,
    client_id: tokenRow.client_id,
    client_name: client?.name ?? null,
    user_email: tokenRow.user_email,
    scope: tokenRow.scope,
  };
}

export async function revokeOAuthToken(
  rawToken: string,
  store: OAuthStore = createDefaultStore()
): Promise<void> {
  const hash = hashOAuthSecret(rawToken);
  const byAccess = await store.findTokenByHash(hash);
  if (byAccess && !byAccess.revoked_at) {
    await store.revokeTokenById(byAccess.id);
    return;
  }
  const byRefresh = await store.findTokenByRefreshHash(hash);
  if (byRefresh && !byRefresh.revoked_at) {
    await store.revokeTokenById(byRefresh.id);
  }
}
