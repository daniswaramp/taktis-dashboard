import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleMcpHttpPost, handleMcpRequest, MCP_TOOLS } from '../src/lib/mcp';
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
});
