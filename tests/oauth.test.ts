import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { authenticateRequest } from '../src/lib/auth';
import {
  createAuthorizationCode,
  createOAuthClient,
  exchangeAuthorizationCode,
  exchangeClientCredentials,
  refreshOAuthToken,
  matchesRedirectUri,
  revokeOAuthToken,
  verifyOAuthAccessToken,
  type OAuthClientRow,
  type OAuthCodeRow,
  type OAuthStore,
  type OAuthTokenRow,
} from '../src/lib/oauth';
import { HttpError } from '../src/lib/types';

function createMemoryOAuthStore(): OAuthStore {
  const clients: OAuthClientRow[] = [];
  const codes: OAuthCodeRow[] = [];
  const tokens: OAuthTokenRow[] = [];

  return {
    async findClientByClientId(clientId) {
      return clients.find((c) => c.client_id === clientId) ?? null;
    },
    async listClients() {
      return clients.map(({ client_secret_hash: _h, ...rest }) => rest);
    },
    async insertClient(row) {
      const created: OAuthClientRow = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        ...row,
      };
      clients.push(created);
      const { client_secret_hash: _h, ...rest } = created;
      return rest;
    },
    async deleteClientById(id) {
      const idx = clients.findIndex((c) => c.id === id);
      if (idx < 0) return false;
      clients.splice(idx, 1);
      return true;
    },
    async insertCode(row) {
      codes.push(row);
    },
    async findCodeByHash(codeHash) {
      return codes.find((c) => c.code_hash === codeHash) ?? null;
    },
    async markCodeUsed(codeHash) {
      const row = codes.find((c) => c.code_hash === codeHash);
      if (row) row.used_at = new Date().toISOString();
    },
    async insertToken(row) {
      const created: OAuthTokenRow = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        revoked_at: null,
        last_used_at: null,
        ...row,
      };
      tokens.push(created);
      return created;
    },
    async findTokenByHash(tokenHash) {
      return tokens.find((t) => t.token_hash === tokenHash) ?? null;
    },
    async findTokenByRefreshHash(refreshHash) {
      return tokens.find((t) => t.refresh_token_hash === refreshHash) ?? null;
    },
    async revokeTokenById(id) {
      const row = tokens.find((t) => t.id === id);
      if (row) row.revoked_at = new Date().toISOString();
    },
    async touchTokenLastUsed(id) {
      const row = tokens.find((t) => t.id === id);
      if (row) row.last_used_at = new Date().toISOString();
    },
  };
}

describe('MCP OAuth 2.1 flows', () => {
  it('supports authorization_code + PKCE S256, single-use code, refresh rotation, and sbo_ auth', async () => {
    const store = createMemoryOAuthStore();
    const { client, client_secret } = await createOAuthClient(
      { name: 'Claude MCP', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] },
      'danis@taktis.id',
      store
    );
    assert.ok(client.client_id.startsWith('mcp_'));
    assert.ok(client_secret?.startsWith('mcps_'));

    const verifier = 'verifier-secret-string-for-pkce-s256-test';
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

    const code = await createAuthorizationCode(
      {
        client_id: client.client_id,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
      },
      'danis@taktis.id',
      store
    );

    const tokenPair = await exchangeAuthorizationCode(
      {
        code,
        client_id: client.client_id,
        client_secret,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        code_verifier: verifier,
      },
      store
    );

    assert.ok(tokenPair.access_token.startsWith('sbo_'));
    assert.ok(tokenPair.refresh_token?.startsWith('sbr_'));

    // Single-use code enforcement
    await assert.rejects(
      () =>
        exchangeAuthorizationCode(
          {
            code,
            client_id: client.client_id,
            client_secret,
            redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
            code_verifier: verifier,
          },
          store
        ),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );

    // Authenticate request with sbo_ token
    const req = new Request('https://taktis.example.com/api/mcp', {
      headers: { Authorization: `Bearer ${tokenPair.access_token}` },
    });
    const authCtx = await authenticateRequest(req, {
      verifyOAuthToken: (raw) => verifyOAuthAccessToken(raw, store),
    });
    assert.equal(authCtx.kind, 'oauth');
    assert.equal(authCtx.actor, 'Claude MCP (danis@taktis.id)');

    // Refresh token rotation revokes old token
    const rotated = await refreshOAuthToken(
      {
        refresh_token: tokenPair.refresh_token!,
        client_id: client.client_id,
        client_secret,
      },
      store
    );
    assert.notEqual(rotated.access_token, tokenPair.access_token);
    const oldLookup = await verifyOAuthAccessToken(tokenPair.access_token, store);
    assert.equal(oldLookup, null);
  });

  it('supports client_credentials grant for headless agents and rejects wrong secret', async () => {
    const store = createMemoryOAuthStore();
    const { client, client_secret } = await createOAuthClient(
      { name: 'n8n Agent' },
      'danis@taktis.id',
      store
    );

    await assert.rejects(
      () =>
        exchangeClientCredentials(
          { client_id: client.client_id, client_secret: 'wrong' },
          store
        ),
      (err: unknown) => err instanceof HttpError && err.status === 401
    );

    const token = await exchangeClientCredentials(
      { client_id: client.client_id, client_secret: client_secret! },
      store
    );
    assert.ok(token.access_token.startsWith('sbo_'));
  });

  it('supports wildcard Google OAuth relay redirect URIs and token revocation', async () => {
    const store = createMemoryOAuthStore();
    assert.equal(
      matchesRedirectUri(
        'https://oauth-redirect.googleusercontent.com/r/*',
        'https://oauth-redirect.googleusercontent.com/r/abc123'
      ),
      true
    );
    assert.equal(
      matchesRedirectUri(
        'https://oauth-redirect.googleusercontent.com/r/*',
        'https://evil.example.com/r/abc123'
      ),
      false
    );

    const { client, client_secret } = await createOAuthClient(
      {
        name: 'Gemini Web',
        redirect_uris: ['https://oauth-redirect.googleusercontent.com/r/*'],
      },
      'user:owner@example.com',
      store
    );

    const code = await createAuthorizationCode(
      {
        client_id: client.client_id,
        redirect_uri: 'https://oauth-redirect.googleusercontent.com/r/project-1',
      },
      'owner@example.com',
      store
    );

    const tokens = await exchangeAuthorizationCode(
      {
        code,
        client_id: client.client_id,
        client_secret,
        redirect_uri: 'https://oauth-redirect.googleusercontent.com/r/project-1',
      },
      store
    );

    assert.ok(await verifyOAuthAccessToken(tokens.access_token, store));
    await revokeOAuthToken(tokens.access_token, store);
    assert.equal(await verifyOAuthAccessToken(tokens.access_token, store), null);
  });

  it('generates client_id and client_secret for Gemini Web preset redirect URIs', async () => {
    const store = createMemoryOAuthStore();
    const { client, client_secret } = await createOAuthClient(
      {
        name: 'Gemini Web',
        redirect_uris: [
          'https://oauth-redirect.googleusercontent.com/r/*',
          'https://oauth-redirect-sandbox.googleusercontent.com/r/*',
          'https://gemini.google.com/app',
        ],
      },
      'danis@taktis.id',
      store
    );
    assert.ok(client.client_id.startsWith('mcp_'));
    assert.ok(client_secret && client_secret.startsWith('mcps_'));
    assert.equal(client.redirect_uris.length, 3);
  });

  it('matches Vertex AI Search Gemini callback and localhost ephemeral port wildcards for Antigravity/CLI', () => {
    assert.equal(
      matchesRedirectUri(
        'https://vertexaisearch.cloud.google.com/*',
        'https://vertexaisearch.cloud.google.com/oauth-redirect'
      ),
      true
    );
    assert.equal(
      matchesRedirectUri('http://localhost/*', 'http://localhost:54321/callback'),
      true
    );
    assert.equal(
      matchesRedirectUri('http://127.0.0.1/*', 'http://127.0.0.1:49200/oauth/cb'),
      true
    );
    assert.equal(
      matchesRedirectUri('http://localhost/*', 'https://evil.example.com:54321/callback'),
      false
    );
  });
});
