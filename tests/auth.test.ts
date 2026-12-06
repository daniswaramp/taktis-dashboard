import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticateRequest,
  generateApiKey,
  hashApiKey,
  jsonError,
  requireSessionAuth,
  type AuthDeps,
} from '../src/lib/auth';
import { HttpError } from '../src/lib/types';

describe('API key generation & hashing', () => {
  it('generates sb_ prefixed keys with matching 10-char prefix and sha256 hash', () => {
    const { raw, prefix, hash } = generateApiKey();
    assert.ok(raw.startsWith('sb_'));
    assert.equal(prefix, raw.slice(0, 10));
    assert.equal(hashApiKey(raw), hash);
    assert.match(hash, /^[a-f0-9]{64}$/);
  });
});

describe('authenticateRequest', () => {
  it('authenticates a valid Bearer API key and touches last_used_at', async () => {
    const { raw, hash } = generateApiKey();
    let touchedId: string | null = null;

    const deps: AuthDeps = {
      findApiKeyByHash: async (lookupHash) => {
        if (lookupHash === hash) {
          return { id: 'key-123', name: 'Claude Agent', created_by: 'owner@example.com' };
        }
        return null;
      },
      touchApiKeyLastUsed: async (id) => {
        touchedId = id;
      },
    };

    const req = new Request('http://localhost/api/v1/pages', {
      headers: { Authorization: `Bearer ${raw}` },
    });

    const ctx = await authenticateRequest(req, deps);
    assert.deepEqual(ctx, {
      kind: 'api_key',
      actor: 'Claude Agent',
      keyId: 'key-123',
    });
    assert.equal(touchedId, 'key-123');
  });

  it('throws HttpError 401 for an invalid Bearer token', async () => {
    const deps: AuthDeps = {
      findApiKeyByHash: async () => null,
    };

    const req = new Request('http://localhost/api/v1/pages', {
      headers: { Authorization: 'Bearer sb_invalid_token' },
    });

    await assert.rejects(
      () => authenticateRequest(req, deps),
      (err: unknown) => err instanceof HttpError && err.status === 401
    );
  });

  it('throws HttpError 401 when neither Bearer token nor session is present', async () => {
    const deps: AuthDeps = {
      getSessionUser: async () => null,
    };

    const req = new Request('http://localhost/api/v1/pages');

    await assert.rejects(
      () => authenticateRequest(req, deps),
      (err: unknown) => err instanceof HttpError && err.status === 401
    );
  });

  it('throws HttpError 403 when session email is NOT in allowed_emails', async () => {
    const deps: AuthDeps = {
      getSessionUser: async () => ({ email: 'intruder@example.com' }),
      isEmailAllowed: async () => false,
    };

    const req = new Request('http://localhost/api/v1/pages');

    await assert.rejects(
      () => authenticateRequest(req, deps),
      (err: unknown) => err instanceof HttpError && err.status === 403
    );
  });

  it('authenticates session user case-insensitively when email IS in allowed_emails', async () => {
    let checkedEmail = '';
    const allowed = new Set(['friend@example.com']);

    const deps: AuthDeps = {
      getSessionUser: async () => ({ email: 'Friend@Example.COM' }),
      isEmailAllowed: async (email) => {
        checkedEmail = email;
        return allowed.has(email.toLowerCase());
      },
    };

    const req = new Request('http://localhost/api/v1/pages');
    const ctx = await authenticateRequest(req, deps);

    assert.equal(checkedEmail, 'friend@example.com');
    assert.deepEqual(ctx, {
      kind: 'user',
      actor: 'friend@example.com',
    });
  });
});

describe('requireSessionAuth', () => {
  it('rejects Bearer API keys with 403', async () => {
    const { raw, hash } = generateApiKey();
    const deps: AuthDeps = {
      findApiKeyByHash: async (h) =>
        h === hash ? { id: 'key-1', name: 'Bot', created_by: null } : null,
      touchApiKeyLastUsed: async () => {},
    };

    const req = new Request('http://localhost/api/v1/keys', {
      headers: { Authorization: `Bearer ${raw}` },
    });

    await assert.rejects(
      () => requireSessionAuth(req, deps),
      (err: unknown) => err instanceof HttpError && err.status === 403
    );
  });

  it('allows an allowed human session', async () => {
    const deps: AuthDeps = {
      getSessionUser: async () => ({ email: 'owner@example.com' }),
      isEmailAllowed: async () => true,
    };

    const req = new Request('http://localhost/api/v1/keys');
    const ctx = await requireSessionAuth(req, deps);
    assert.deepEqual(ctx, { kind: 'user', actor: 'owner@example.com' });
  });
});

describe('jsonError', () => {
  it('serializes HttpError with status and code', async () => {
    const res = jsonError(new HttpError(403, 'Forbidden', 'FORBIDDEN'));
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'Forbidden', code: 'FORBIDDEN' });
  });

  it('serializes unknown errors as 500 without leaking details', async () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      const res = jsonError(new Error('secret db string'));
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { error: 'Internal server error' });
    } finally {
      console.error = originalError;
    }
  });
});
