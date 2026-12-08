import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GET as getAuthServerSubpath } from '../src/app/.well-known/oauth-authorization-server/[...slug]/route';
import { GET as getGeminiMetadata } from '../src/app/.well-known/oauth-protected-resource/api/mcp/gemini/route';
import { GET as getRootMcpMetadata } from '../src/app/.well-known/oauth-protected-resource/mcp/route';
import { GET as getMcpAliasRoute } from '../src/app/mcp/route';
import {
  getMcpTools,
  getPublicOrigin,
  handleMcpHttpDelete,
  handleMcpHttpGet,
  handleMcpHttpOptions,
  handleMcpHttpPost,
  handleMcpRequest,
  MCP_TOOLS,
} from '../src/lib/mcp';
import { HttpError, type AuthContext } from '../src/lib/types';

const AUTH: AuthContext = {
  kind: 'oauth',
  actor: 'Claude Web (danis@taktis.id)',
  clientId: 'mcp_123',
};

describe('MCP database tools & OAuth 401 discovery', () => {
  it('exposes query_database, create_database_item, update_item_properties, and list_activity in tools/list', () => {
    const names = new Set(MCP_TOOLS.map((t) => t.name));
    assert.ok(names.has('query_database'));
    assert.ok(names.has('create_database_item'));
    assert.ok(names.has('update_item_properties'));
    assert.ok(names.has('list_activity'));
  });

  it('dispatches update_item_properties with auth.actor attribution', async () => {
    let calledWith: { pageId: string; patch: Record<string, unknown>; actor: string } | null = null;
    const res = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'update_item_properties',
          arguments: {
            page_id: 'page-1',
            properties: { status: 'done' },
          },
        },
      },
      AUTH,
      {
        updatePageProperties: async (pageId, patch, actor) => {
          calledWith = { pageId, patch, actor };
          return {
            id: pageId,
            parent_id: 'db-1',
            title: 'Task',
            icon: null,
            is_template: false,
            archived: false,
            position: 0,
            created_by: 'danis@taktis.id',
            updated_by: actor,
            properties: patch,
            created_at: '',
            updated_at: '',
          };
        },
      }
    );

    assert.ok(res && 'result' in res);
    assert.deepEqual(calledWith, {
      pageId: 'page-1',
      patch: { status: 'done' },
      actor: 'Claude Web (danis@taktis.id)',
    });
  });

  it('includes WWW-Authenticate resource_metadata header on 401 from /api/mcp', async () => {
    const req = new Request('https://taktis.example.com/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });

    const res = await handleMcpHttpPost(req, {
      authenticate: async () => {
        throw new HttpError(401, 'Authentication required', 'UNAUTHORIZED');
      },
    });

    assert.equal(res.status, 401);
    assert.equal(
      res.headers.get('www-authenticate'),
      'Bearer resource_metadata="https://taktis.example.com/.well-known/oauth-protected-resource"'
    );
  });

  it('negotiates protocol versions for Claude/Antigravity/Gemini and strips null array types for Gemini', async () => {
    const claudeInit = await handleMcpRequest(
      { jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      AUTH
    );
    assert.ok(claudeInit && 'result' in claudeInit);
    assert.equal((claudeInit.result as { protocolVersion: string }).protocolVersion, '2025-06-18');

    const legacyInit = await handleMcpRequest(
      { jsonrpc: '2.0', id: 11, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      AUTH
    );
    assert.ok(legacyInit && 'result' in legacyInit);
    assert.equal((legacyInit.result as { protocolVersion: string }).protocolVersion, '2024-11-05');

    const geminiTools = getMcpTools('gemini');
    assert.equal(geminiTools.length, MCP_TOOLS.length);

    function assertGeminiSafeSchema(node: unknown, parentKey?: string, isRoot = true): void {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach((child) => assertGeminiSafeSchema(child, parentKey, false));
        return;
      }
      const rec = node as Record<string, unknown>;
      if (parentKey !== 'properties' && 'type' in rec) {
        assert.equal(typeof rec.type, 'string', `Expected scalar schema type, got ${JSON.stringify(rec.type)}`);
        if (rec.type === 'object' && !isRoot) {
          const props = rec.properties as Record<string, unknown> | undefined;
          assert.ok(props && Object.keys(props).length > 0, 'Nested Gemini OBJECT schema must define non-empty properties');
        }
      }
      for (const [k, v] of Object.entries(rec)) {
        assertGeminiSafeSchema(v, k, false);
      }
    }

    for (const tool of geminiTools) {
      assertGeminiSafeSchema(tool.inputSchema);
    }

    // Auto-selects Gemini schema when authenticated as a Gemini Web OAuth client
    const geminiListRes = await handleMcpHttpPost(
      new Request('https://taktis.example.com/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'tools/list' }),
      }),
      {
        authenticate: async () => ({
          kind: 'oauth',
          actor: 'Gemini Web (danis@taktis.id)',
          clientId: 'mcp_gemini',
        }),
      }
    );
    const geminiListBody = (await geminiListRes.json()) as { result: { tools: typeof geminiTools } };
    for (const tool of geminiListBody.result.tools) {
      assertGeminiSafeSchema(tool.inputSchema);
    }

    // Accepts JSON-stringified properties for compatibility with strict tool callers
    let patched = false;
    const strPropsRes = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: {
          name: 'update_item_properties',
          arguments: {
            page_id: 'page-1',
            properties: JSON.stringify({ status: 'done' }),
          },
        },
      },
      AUTH,
      {
        updatePageProperties: async (pageId, patch) => {
          patched = patch.status === 'done';
          return {
            id: pageId,
            parent_id: 'db-1',
            title: 'Task',
            icon: null,
            is_template: false,
            archived: false,
            position: 0,
            created_by: 'danis@taktis.id',
            properties: patch,
            created_at: '',
            updated_at: '',
          };
        },
      }
    );
    assert.ok(strPropsRes && 'result' in strPropsRes);
    assert.equal(patched, true);
  });

  it('handles GET 401 discovery, DELETE/OPTIONS CORS, /mcp alias, /api/mcp/gemini metadata, and forwarded origin', async () => {
    const unauthGet = await handleMcpHttpGet(new Request('https://app.example.com/api/mcp'));
    assert.equal(unauthGet.status, 401);
    assert.equal(
      unauthGet.headers.get('www-authenticate'),
      'Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource"'
    );

    const mcpAliasUnauth = await getMcpAliasRoute(new Request('https://app.example.com/mcp'));
    assert.equal(mcpAliasUnauth.status, 401);
    assert.equal(
      mcpAliasUnauth.headers.get('www-authenticate'),
      'Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource/mcp"'
    );

    assert.equal(handleMcpHttpDelete().status, 204);
    assert.equal(handleMcpHttpOptions().headers.get('access-control-allow-origin'), '*');

    const forwardedReq = new Request('http://internal:3000/.well-known/oauth-protected-resource/mcp', {
      headers: { 'x-forwarded-host': 'taktis.vercel.app', 'x-forwarded-proto': 'https' },
    });
    assert.equal(getPublicOrigin(forwardedReq), 'https://taktis.vercel.app');

    const rootMcpMeta = (await (await getRootMcpMetadata(forwardedReq)).json()) as { resource: string };
    assert.equal(rootMcpMeta.resource, 'https://taktis.vercel.app/mcp');

    const geminiMeta = (await (
      await getGeminiMetadata(new Request('https://taktis.vercel.com/.well-known/oauth-protected-resource/api/mcp/gemini'))
    ).json()) as { resource: string };
    assert.equal(geminiMeta.resource, 'https://taktis.vercel.com/api/mcp/gemini');

    const authSub = await getAuthServerSubpath(
      new Request('https://taktis.vercel.app/.well-known/oauth-authorization-server/api/mcp')
    );
    assert.equal(authSub.status, 200);
    const authSubBody = (await authSub.json()) as { issuer: string; token_endpoint: string };
    assert.equal(authSubBody.issuer, 'https://taktis.vercel.app');
    assert.equal(authSubBody.token_endpoint, 'https://taktis.vercel.app/api/oauth/token');

    const ac = new AbortController();
    const sseRes = await handleMcpHttpGet(
      new Request('https://taktis.vercel.app/api/mcp', {
        headers: {
          Authorization: 'Bearer test',
          Accept: 'text/event-stream',
        },
        signal: ac.signal,
      }),
      { authenticate: async () => AUTH }
    );
    assert.equal(sseRes.status, 200);
    assert.equal(sseRes.headers.get('content-type'), 'text/event-stream');
    const reader = sseRes.body?.getReader();
    const chunk = await reader?.read();
    ac.abort();
    const decoded = new TextDecoder().decode(chunk?.value);
    assert.ok(decoded.includes('event: endpoint'));
    assert.ok(decoded.includes('data: /api/mcp'));
  });
});
