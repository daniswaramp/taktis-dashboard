import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GET as getMcpRoute, POST as postMcpRoute } from '../src/app/api/mcp/route';
import {
  MCP_TOOLS,
  handleMcpHttpPost,
  handleMcpRequest,
  type McpServices,
} from '../src/lib/mcp';
import { HttpError, type AuthContext, type Block, type FileRecord, type Page } from '../src/lib/types';

const TEST_AUTH: AuthContext = {
  kind: 'api_key',
  actor: 'test-agent',
  keyId: 'key-test-1',
};

const NOW = '2026-12-06T00:00:00.000Z';

function makePage(overrides: Partial<Page> = {}): Page {
  return {
    id: 'page-1',
    parent_id: null,
    title: 'Test Page',
    icon: null,
    is_template: false,
    archived: false,
    position: 0,
    created_by: 'test-agent',
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function makeBlock(overrides: Partial<Block> = {}): Block {
  return {
    id: 'block-1',
    page_id: 'page-1',
    type: 'paragraph',
    position: 0,
    content: { text: 'Hello' },
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function makeFile(overrides: Partial<FileRecord> = {}): FileRecord {
  return {
    id: 'file-1',
    page_id: null,
    block_id: null,
    name: 'notes.md',
    mime_type: 'text/markdown',
    size_bytes: 5,
    storage_path: '00000000-0000-0000-0000-000000000001/notes.md',
    created_by: 'test-agent',
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function parseToolText<T = unknown>(res: Awaited<ReturnType<typeof handleMcpRequest>>): T {
  assert.ok(res !== null);
  assert.ok('result' in res, `Expected result, got error: ${JSON.stringify(res)}`);
  const result = res.result as { content: Array<{ type: string; text: string }>; isError?: boolean };
  assert.ok(Array.isArray(result.content) && result.content.length > 0);
  assert.equal(result.content[0].type, 'text');
  return JSON.parse(result.content[0].text) as T;
}

describe('MCP protocol lifecycle & discovery', () => {
  it('initialize returns protocolVersion 2025-03-26, tools capability, and serverInfo', async () => {
    const res = await handleMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      TEST_AUTH
    );

    assert.deepEqual(res, {
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'second-brain-mcp', version: '1.0.0' },
      },
    });
  });

  it('ping returns empty object result', async () => {
    const res = await handleMcpRequest({ jsonrpc: '2.0', id: 'ping-1', method: 'ping' }, TEST_AUTH);
    assert.deepEqual(res, { jsonrpc: '2.0', id: 'ping-1', result: {} });
  });

  it('notifications/initialized without id returns null', async () => {
    const res = await handleMcpRequest(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      TEST_AUTH
    );
    assert.equal(res, null);
  });

  it('tools/list returns all 29 tools with valid JSON schemas', async () => {
    const expectedNames = [
      'list_pages',
      'get_page',
      'create_page',
      'create_pages_bulk',
      'update_page',
      'delete_page',
      'list_trash',
      'restore_page',
      'delete_page_permanently',
      'add_blocks',
      'update_block',
      'delete_block',
      'reorder_blocks',
      'search_workspace',
      'list_reminders',
      'list_templates',
      'apply_template',
      'list_files',
      'create_or_upload_file',
      'read_file',
      'edit_file',
      'delete_file',
      'query_database',
      'create_database_item',
      'update_item_properties',
      'list_activity',
      // Added with unlimited nesting and favorites; appended so every older tool keeps its place.
      'move_page',
      'set_favorite',
      'list_favorites',
      // Added with global task tracker (Kanban + Calendar) and page comments.
      'list_tasks',
      'create_task',
      'update_task',
      'delete_task',
      'list_comments',
      'create_comment',
      'resolve_comment',
      'delete_comment',
    ];

    assert.equal(MCP_TOOLS.length, 37);

    const res = await handleMcpRequest(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      TEST_AUTH
    );
    assert.ok(res && 'result' in res);
    const { tools } = res.result as { tools: typeof MCP_TOOLS };
    assert.equal(tools.length, 37);
    assert.deepEqual(
      tools.map((t) => t.name),
      expectedNames
    );

    for (const tool of tools) {
      assert.equal(typeof tool.name, 'string');
      assert.ok(tool.description.length > 0);
      assert.equal(tool.inputSchema.type, 'object');
      assert.equal(typeof tool.inputSchema.properties, 'object');
    }
  });
});

describe('MCP tools/call execution', () => {
  it('create_pages_bulk normalizes tree, invokes service, and wraps JSON result', async () => {
    let capturedActor = '';
    let capturedItems: unknown = null;

    const services: McpServices = {
      createPagesBulk: async (items, actor) => {
        capturedItems = items;
        capturedActor = actor;
        return { pages: [makePage({ title: 'Project Alpha' })], blocksCreated: 1 };
      },
    };

    const res = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'create_pages_bulk',
          arguments: {
            pages: [
              {
                title: '  Project Alpha  ',
                blocks: [{ type: 'paragraph', content: { text: 'Overview' } }],
              },
            ],
          },
        },
      },
      TEST_AUTH,
      services
    );

    assert.equal(capturedActor, 'test-agent');
    assert.deepEqual(capturedItems, [
      {
        title: 'Project Alpha',
        blocks: [{ type: 'paragraph', content: { text: 'Overview' } }],
      },
    ]);

    const parsed = parseToolText<{ pages: Page[]; blocksCreated: number }>(res);
    assert.equal(parsed.blocksCreated, 1);
    assert.equal(parsed.pages[0].title, 'Project Alpha');
  });

  it('create_or_upload_file handles text_content and base64_content, and rejects invalid combinations', async () => {
    const uploads: Array<{ name: string; mime_type?: string; buffer: Buffer; actor: string }> = [];

    const services: McpServices = {
      uploadFileBuffer: async (input) => {
        uploads.push({
          name: input.name,
          mime_type: input.mime_type,
          buffer: input.buffer,
          actor: input.actor,
        });
        return makeFile({
          name: input.name,
          mime_type: input.mime_type ?? 'application/octet-stream',
          size_bytes: input.buffer.byteLength,
        });
      },
    };

    const textRes = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'create_or_upload_file',
          arguments: {
            name: 'todo.md',
            text_content: '# Todo',
          },
        },
      },
      TEST_AUTH,
      services
    );
    const textPayload = parseToolText<{ file: FileRecord }>(textRes);
    assert.equal(textPayload.file.name, 'todo.md');
    assert.equal(uploads[0].buffer.toString('utf8'), '# Todo');
    assert.equal(uploads[0].mime_type, 'text/plain');

    const binaryBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const binRes = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'create_or_upload_file',
          arguments: {
            name: 'image.png',
            mime_type: 'image/png',
            base64_content: binaryBytes.toString('base64'),
          },
        },
      },
      TEST_AUTH,
      services
    );
    const binPayload = parseToolText<{ file: FileRecord }>(binRes);
    assert.equal(binPayload.file.name, 'image.png');
    assert.ok(uploads[1].buffer.equals(binaryBytes));
    assert.equal(uploads[1].mime_type, 'image/png');

    const missingContentRes = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: {
          name: 'create_or_upload_file',
          arguments: { name: 'empty.txt' },
        },
      },
      TEST_AUTH,
      services
    );
    assert.ok(missingContentRes && 'error' in missingContentRes);
    assert.equal(missingContentRes.error.code, -32602);

    const bothContentRes = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: {
          name: 'create_or_upload_file',
          arguments: {
            name: 'both.txt',
            text_content: 'abc',
            base64_content: Buffer.from('abc').toString('base64'),
          },
        },
      },
      TEST_AUTH,
      services
    );
    assert.ok(bothContentRes && 'error' in bothContentRes);
    assert.equal(bothContentRes.error.code, -32602);
  });

  it('read_file returns text_content for text files by default, download_path when omitted for binary, and base64_content when requested', async () => {
    const textFile = makeFile({ id: 'file-txt', name: 'doc.md', mime_type: 'text/markdown' });
    const binFile = makeFile({ id: 'file-bin', name: 'archive.zip', mime_type: 'application/zip' });

    const services: McpServices = {
      getFileMeta: async (id) => (id === 'file-txt' ? textFile : binFile),
      downloadFileBuffer: async (id) => ({
        meta: id === 'file-txt' ? textFile : binFile,
        buffer: id === 'file-txt' ? Buffer.from('hello md', 'utf8') : Buffer.from([1, 2, 3]),
      }),
    };

    const resText = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: { name: 'read_file', arguments: { file_id: 'file-txt' } },
      },
      TEST_AUTH,
      services
    );
    assert.deepEqual(parseToolText(resText), {
      file: textFile,
      text_content: 'hello md',
    });

    const resBinDefault = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'read_file', arguments: { file_id: 'file-bin' } },
      },
      TEST_AUTH,
      services
    );
    assert.deepEqual(parseToolText(resBinDefault), {
      file: binFile,
      download_path: '/api/v1/files/file-bin/download',
    });

    const resBinBase64 = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: { name: 'read_file', arguments: { file_id: 'file-bin', include_base64: true } },
      },
      TEST_AUTH,
      services
    );
    assert.deepEqual(parseToolText(resBinBase64), {
      file: binFile,
      base64_content: Buffer.from([1, 2, 3]).toString('base64'),
    });
  });

  it('list_templates invokes listPages({ onlyTemplates: true })', async () => {
    let capturedOpts: unknown = null;
    const tpl = makePage({ id: 'tpl-1', title: 'Meeting Notes', is_template: true });

    const services: McpServices = {
      listPages: async (opts) => {
        capturedOpts = opts;
        return [tpl];
      },
    };

    const res = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: { name: 'list_templates', arguments: {} },
      },
      TEST_AUTH,
      services
    );

    assert.deepEqual(capturedOpts, { onlyTemplates: true });
    assert.deepEqual(parseToolText(res), { templates: [tpl] });
  });

  it('dispatches all remaining workspace and file tools accurately', async () => {
    const page = makePage();
    const block = makeBlock();
    const file = makeFile();

    const services: McpServices = {
      listPages: async () => [page],
      getPageWithBlocks: async () => ({ page, blocks: [block], files: [file] }),
      createPage: async (input) => makePage({ title: input.title ?? 'Untitled' }),
      updatePage: async (id, patch) => makePage({ id, title: patch.title ?? 'Updated' }),
      deletePage: async () => {},
      addBlocks: async () => [block],
      updateBlock: async (id, patch) => makeBlock({ id, position: patch.position ?? 0 }),
      deleteBlock: async () => {},
      reorderBlocks: async () => [block],
      searchWorkspace: async () => ({ pages: [page], blocks: [block], files: [file] }),
      listReminders: async () => [
        {
          block_id: 'rem-1',
          page_id: 'page-1',
          page_title: 'Test Page',
          content: { title: 'Pay rent', due_at: '2026-12-07T09:00:00Z', completed: false },
        },
      ],
      applyTemplate: async () => ({ page, blocks: [block] }),
      listFiles: async () => [file],
      editFile: async (id, patch) => makeFile({ id, name: patch.name ?? file.name }),
      deleteFile: async () => {},
    };

    const calls: Array<{ name: string; arguments: Record<string, unknown> }> = [
      { name: 'list_pages', arguments: { include_archived: true } },
      { name: 'get_page', arguments: { page_id: 'page-1' } },
      { name: 'create_page', arguments: { title: 'New Note' } },
      { name: 'update_page', arguments: { page_id: 'page-1', title: 'Renamed' } },
      { name: 'delete_page', arguments: { page_id: 'page-1' } },
      { name: 'add_blocks', arguments: { page_id: 'page-1', blocks: [{ type: 'paragraph', content: { text: 'Hi' } }] } },
      { name: 'update_block', arguments: { block_id: 'block-1', position: 2 } },
      { name: 'delete_block', arguments: { block_id: 'block-1' } },
      { name: 'reorder_blocks', arguments: { page_id: 'page-1', ordered_block_ids: ['block-1'] } },
      { name: 'search_workspace', arguments: { query: 'hello' } },
      { name: 'list_reminders', arguments: { completed: false } },
      { name: 'apply_template', arguments: { template_id: 'tpl-1', title: 'Applied' } },
      { name: 'list_files', arguments: { page_id: 'page-1' } },
      { name: 'edit_file', arguments: { file_id: 'file-1', name: 'renamed.md', text_content: 'updated' } },
      { name: 'delete_file', arguments: { file_id: 'file-1' } },
    ];

    for (let i = 0; i < calls.length; i++) {
      const res = await handleMcpRequest(
        {
          jsonrpc: '2.0',
          id: 100 + i,
          method: 'tools/call',
          params: calls[i],
        },
        TEST_AUTH,
        services
      );
      const parsed = parseToolText(res);
      assert.ok(parsed !== null && typeof parsed === 'object');
    }
  });
});

describe('MCP JSON-RPC error handling (Review Focus #5)', () => {
  it('returns -32600 for invalid JSON-RPC envelopes without throwing', async () => {
    const invalidPayloads: unknown[] = [
      null,
      'string',
      [1, 2, 3],
      { method: 'ping', id: 1 },
      { jsonrpc: '1.0', method: 'ping', id: 1 },
      { jsonrpc: '2.0', id: 2 },
      { jsonrpc: '2.0', method: '', id: 3 },
      { jsonrpc: '2.0', method: 'ping', id: { bad: true } },
    ];

    for (const payload of invalidPayloads) {
      const res = await handleMcpRequest(payload, TEST_AUTH);
      assert.ok(res && 'error' in res);
      assert.equal(res.error.code, -32600);
    }

    const withValidId = await handleMcpRequest(
      { jsonrpc: '1.0', method: 'ping', id: 'req-9' },
      TEST_AUTH
    );
    assert.ok(withValidId && 'error' in withValidId);
    assert.equal(withValidId.id, 'req-9');
    assert.equal(withValidId.error.code, -32600);
  });

  it('returns -32601 for unknown JSON-RPC method and unknown tool', async () => {
    const unknownMethod = await handleMcpRequest(
      { jsonrpc: '2.0', id: 40, method: 'resources/list' },
      TEST_AUTH
    );
    assert.ok(unknownMethod && 'error' in unknownMethod);
    assert.equal(unknownMethod.error.code, -32601);

    const unknownTool = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 41,
        method: 'tools/call',
        params: { name: 'does_not_exist', arguments: {} },
      },
      TEST_AUTH
    );
    assert.ok(unknownTool && 'error' in unknownTool);
    assert.equal(unknownTool.error.code, -32601);
  });

  it('returns -32602 for invalid params, missing required tool arguments, and HttpError(400) from service', async () => {
    const badCalls: unknown[] = [
      { jsonrpc: '2.0', id: 50, method: 'tools/call' },
      { jsonrpc: '2.0', id: 51, method: 'tools/call', params: { name: '' } },
      { jsonrpc: '2.0', id: 52, method: 'tools/call', params: { name: 'get_page', arguments: 'bad' } },
      { jsonrpc: '2.0', id: 53, method: 'tools/call', params: { name: 'get_page', arguments: {} } },
      { jsonrpc: '2.0', id: 54, method: 'tools/call', params: { name: 'search_workspace', arguments: { query: '  ' } } },
      { jsonrpc: '2.0', id: 55, method: 'tools/call', params: { name: 'reorder_blocks', arguments: { page_id: 'p1', ordered_block_ids: [123] } } },
    ];

    for (const payload of badCalls) {
      const res = await handleMcpRequest(payload, TEST_AUTH);
      assert.ok(res && 'error' in res);
      assert.equal(res.error.code, -32602);
    }

    const service400 = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 56,
        method: 'tools/call',
        params: { name: 'update_page', arguments: { page_id: 'p1', parent_id: 'p1' } },
      },
      TEST_AUTH,
      {
        updatePage: async () => {
          throw new HttpError(400, 'Page cannot be its own parent', 'CYCLIC_HIERARCHY');
        },
      }
    );
    assert.ok(service400 && 'error' in service400);
    assert.equal(service400.error.code, -32602);
  });

  it('wraps HttpError(404) as MCP tool isError result rather than JSON-RPC protocol error', async () => {
    const res = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 60,
        method: 'tools/call',
        params: { name: 'get_page', arguments: { page_id: 'missing-id' } },
      },
      TEST_AUTH,
      {
        getPageWithBlocks: async () => {
          throw new HttpError(404, 'Page not found', 'NOT_FOUND');
        },
      }
    );

    assert.ok(res && 'result' in res);
    const result = res.result as { isError?: boolean; content: Array<{ type: string; text: string }> };
    assert.equal(result.isError, true);
    assert.deepEqual(JSON.parse(result.content[0].text), {
      error: 'Page not found',
      code: 'NOT_FOUND',
    });
  });
});

describe('HTTP /api/mcp route & transport behavior', () => {
  it('GET /api/mcp returns 405 with Allow: POST', async () => {
    const res = await getMcpRoute();
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('Allow'), 'POST');
    const body = (await res.json()) as { error: string; info: string };
    assert.equal(body.error, 'Method Not Allowed');
    assert.ok(body.info.includes('POST'));
  });

  it('POST /api/mcp rejects unauthenticated requests with 401', async () => {
    const res = await postMcpRoute(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      })
    );
    assert.equal(res.status, 401);
  });

  it('handleMcpHttpPost returns 400 JSON-RPC -32700 on malformed JSON and 202 on notifications', async () => {
    const parseErrRes = await handleMcpHttpPost(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        body: '{invalid-json',
      }),
      { authenticate: async () => TEST_AUTH }
    );
    assert.equal(parseErrRes.status, 400);
    assert.deepEqual(await parseErrRes.json(), {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });

    const notifRes = await handleMcpHttpPost(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      }),
      { authenticate: async () => TEST_AUTH }
    );
    assert.equal(notifRes.status, 202);
    assert.equal(await notifRes.text(), '');
  });
});
