import { jsonError, requireAuth } from './auth';
import {
  deleteFile,
  downloadFileBuffer,
  editFile,
  getFileMeta,
  listFiles,
  uploadFileBuffer,
} from './files';
import {
  isPlainObject,
  normalizeBulkPagesPayload,
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalNumber,
  optionalString,
  requiredNonEmptyString,
} from './http';
import {
  BLOCK_TYPES,
  HttpError,
  isTextEditableFile,
  type AuthContext,
  type BlockType,
} from './types';
import {
  addBlocks,
  applyTemplate,
  createPage,
  createPagesBulk,
  deleteBlock,
  deletePage,
  getPageWithBlocks,
  listPages,
  listReminders,
  reorderBlocks,
  searchWorkspace,
  updateBlock,
  updatePage,
} from './workspace';

export type JsonRpcId = string | number | null;

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface McpServices {
  listPages?: typeof listPages;
  getPageWithBlocks?: typeof getPageWithBlocks;
  createPage?: typeof createPage;
  createPagesBulk?: typeof createPagesBulk;
  updatePage?: typeof updatePage;
  deletePage?: typeof deletePage;
  addBlocks?: typeof addBlocks;
  updateBlock?: typeof updateBlock;
  deleteBlock?: typeof deleteBlock;
  reorderBlocks?: typeof reorderBlocks;
  searchWorkspace?: typeof searchWorkspace;
  listReminders?: typeof listReminders;
  applyTemplate?: typeof applyTemplate;
  listFiles?: typeof listFiles;
  getFileMeta?: typeof getFileMeta;
  uploadFileBuffer?: typeof uploadFileBuffer;
  downloadFileBuffer?: typeof downloadFileBuffer;
  editFile?: typeof editFile;
  deleteFile?: typeof deleteFile;
}

type ResolvedMcpServices = Required<McpServices>;

const BLOCK_TYPE_SET: ReadonlySet<string> = new Set(BLOCK_TYPES);

const BLOCK_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: [...BLOCK_TYPES] },
    content: { type: 'object' },
    position: { type: 'number' },
  },
  required: ['type'],
};

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'list_pages',
    description: 'List workspace pages ordered by position.',
    inputSchema: {
      type: 'object',
      properties: {
        include_archived: { type: 'boolean', description: 'Include archived pages.' },
      },
    },
  },
  {
    name: 'get_page',
    description: 'Fetch a single page with its ordered blocks and linked files.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'UUID of the page.' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'create_page',
    description: 'Create a new page in the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        parent_id: { type: ['string', 'null'] },
        icon: { type: ['string', 'null'] },
        is_template: { type: 'boolean' },
        position: { type: 'number' },
      },
    },
  },
  {
    name: 'create_pages_bulk',
    description: 'Create a nested tree of pages, child pages, and blocks in one call.',
    inputSchema: {
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          description: 'Array of BulkPageInput nodes with optional blocks and nested children.',
          items: { type: 'object' },
        },
      },
      required: ['pages'],
    },
  },
  {
    name: 'update_page',
    description: 'Update page metadata (title, icon, parent_id, template/archived status, position).',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        title: { type: 'string' },
        icon: { type: ['string', 'null'] },
        parent_id: { type: ['string', 'null'] },
        is_template: { type: 'boolean' },
        archived: { type: 'boolean' },
        position: { type: 'number' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'delete_page',
    description: 'Delete a page and its cascading child pages and blocks.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'add_blocks',
    description: 'Append one or more blocks to a page.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        blocks: { type: 'array', items: BLOCK_INPUT_SCHEMA },
      },
      required: ['page_id', 'blocks'],
    },
  },
  {
    name: 'update_block',
    description: 'Update a block type, content, or position.',
    inputSchema: {
      type: 'object',
      properties: {
        block_id: { type: 'string' },
        type: { type: 'string', enum: [...BLOCK_TYPES] },
        content: { type: 'object' },
        position: { type: 'number' },
      },
      required: ['block_id'],
    },
  },
  {
    name: 'delete_block',
    description: 'Delete a single block by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        block_id: { type: 'string' },
      },
      required: ['block_id'],
    },
  },
  {
    name: 'reorder_blocks',
    description: 'Reorder blocks within a page according to ordered_block_ids.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        ordered_block_ids: { type: 'array', items: { type: 'string' } },
      },
      required: ['page_id', 'ordered_block_ids'],
    },
  },
  {
    name: 'search_workspace',
    description: 'Search non-archived page titles, block contents, and file names.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_reminders',
    description: 'List reminder blocks filtered by completion status and due date bounds.',
    inputSchema: {
      type: 'object',
      properties: {
        completed: { type: 'boolean' },
        before: { type: 'string', description: 'ISO 8601 upper bound for due_at.' },
        after: { type: 'string', description: 'ISO 8601 lower bound for due_at.' },
      },
    },
  },
  {
    name: 'list_templates',
    description: 'List workspace template pages.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'apply_template',
    description: 'Clone a template page into an existing page or a new page.',
    inputSchema: {
      type: 'object',
      properties: {
        template_id: { type: 'string' },
        page_id: { type: 'string' },
        parent_id: { type: ['string', 'null'] },
        title: { type: 'string' },
      },
      required: ['template_id'],
    },
  },
  {
    name: 'list_files',
    description: 'List workspace file metadata records, optionally filtered by page_id.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
      },
    },
  },
  {
    name: 'create_or_upload_file',
    description: 'Create or upload a file from UTF-8 text_content or base64_content.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        mime_type: { type: 'string' },
        text_content: { type: 'string' },
        base64_content: { type: 'string' },
        page_id: { type: ['string', 'null'] },
        block_id: { type: ['string', 'null'] },
      },
      required: ['name'],
    },
  },
  {
    name: 'read_file',
    description: 'Read file metadata and optionally UTF-8 text or base64 content.',
    inputSchema: {
      type: 'object',
      properties: {
        file_id: { type: 'string' },
        include_text: { type: 'boolean' },
        include_base64: { type: 'boolean' },
      },
      required: ['file_id'],
    },
  },
  {
    name: 'edit_file',
    description: 'Rename a file, update mime_type, or replace content via text_content or base64_content.',
    inputSchema: {
      type: 'object',
      properties: {
        file_id: { type: 'string' },
        name: { type: 'string' },
        text_content: { type: 'string' },
        base64_content: { type: 'string' },
        mime_type: { type: 'string' },
      },
      required: ['file_id'],
    },
  },
  {
    name: 'delete_file',
    description: 'Delete a file from storage and database metadata.',
    inputSchema: {
      type: 'object',
      properties: {
        file_id: { type: 'string' },
      },
      required: ['file_id'],
    },
  },
];

function resolveServices(overrides?: McpServices): ResolvedMcpServices {
  return {
    listPages: overrides?.listPages ?? listPages,
    getPageWithBlocks: overrides?.getPageWithBlocks ?? getPageWithBlocks,
    createPage: overrides?.createPage ?? createPage,
    createPagesBulk: overrides?.createPagesBulk ?? createPagesBulk,
    updatePage: overrides?.updatePage ?? updatePage,
    deletePage: overrides?.deletePage ?? deletePage,
    addBlocks: overrides?.addBlocks ?? addBlocks,
    updateBlock: overrides?.updateBlock ?? updateBlock,
    deleteBlock: overrides?.deleteBlock ?? deleteBlock,
    reorderBlocks: overrides?.reorderBlocks ?? reorderBlocks,
    searchWorkspace: overrides?.searchWorkspace ?? searchWorkspace,
    listReminders: overrides?.listReminders ?? listReminders,
    applyTemplate: overrides?.applyTemplate ?? applyTemplate,
    listFiles: overrides?.listFiles ?? listFiles,
    getFileMeta: overrides?.getFileMeta ?? getFileMeta,
    uploadFileBuffer: overrides?.uploadFileBuffer ?? uploadFileBuffer,
    downloadFileBuffer: overrides?.downloadFileBuffer ?? downloadFileBuffer,
    editFile: overrides?.editFile ?? editFile,
    deleteFile: overrides?.deleteFile ?? deleteFile,
  };
}

function isValidJsonRpcId(value: unknown): value is JsonRpcId {
  return (
    value === null ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function extractIdOrNull(payload: unknown): JsonRpcId {
  if (!isPlainObject(payload)) {
    return null;
  }
  return isValidJsonRpcId(payload.id) ? payload.id : null;
}

function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown
): JsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function decodeBase64Content(raw: string): Buffer {
  const cleaned = raw.replace(/\s+/g, '');
  if (cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    throw new HttpError(400, 'Field "base64_content" must be valid base64', 'VALIDATION_ERROR');
  }
  return Buffer.from(cleaned, 'base64');
}

function assertValidBlockType(type: string): BlockType {
  if (!BLOCK_TYPE_SET.has(type)) {
    throw new HttpError(400, `Unknown block type: ${type}`, 'INVALID_BLOCK_TYPE');
  }
  return type as BlockType;
}

type ToolHandler = (
  args: Record<string, unknown>,
  auth: AuthContext,
  services: ResolvedMcpServices
) => Promise<unknown>;

const TOOL_HANDLERS: Record<string, ToolHandler> = {
  list_pages: async (args, _auth, services) => {
    const includeArchived = optionalBoolean(args, 'include_archived');
    const pages = await services.listPages({ includeArchived: includeArchived ?? false });
    return { pages };
  },

  get_page: async (args, _auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    return services.getPageWithBlocks(pageId);
  },

  create_page: async (args, auth, services) => {
    const title = optionalNullableString(args, 'title');
    const parentId = normalizeNullableId(optionalNullableString(args, 'parent_id'));
    const icon = optionalNullableString(args, 'icon');
    const isTemplate = optionalBoolean(args, 'is_template');
    const position = optionalNumber(args, 'position');

    const page = await services.createPage({
      title: title ?? undefined,
      parent_id: parentId,
      icon,
      is_template: isTemplate,
      position,
      actor: auth.actor,
    });
    return { page };
  },

  create_pages_bulk: async (args, auth, services) => {
    if (args.pages === undefined) {
      throw new HttpError(400, 'Field "pages" is required', 'VALIDATION_ERROR');
    }
    const items = normalizeBulkPagesPayload({ pages: args.pages });
    return services.createPagesBulk(items, auth.actor);
  },

  update_page: async (args, _auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    const title = optionalString(args, 'title');
    const icon = optionalNullableString(args, 'icon');
    const parentId = normalizeNullableId(optionalNullableString(args, 'parent_id'));
    const isTemplate = optionalBoolean(args, 'is_template');
    const archived = optionalBoolean(args, 'archived');
    const position = optionalNumber(args, 'position');

    const page = await services.updatePage(pageId, {
      title,
      icon,
      parent_id: parentId,
      is_template: isTemplate,
      archived,
      position,
    });
    return { page };
  },

  delete_page: async (args, _auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    await services.deletePage(pageId);
    return { ok: true };
  },

  add_blocks: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    if (!Array.isArray(args.blocks)) {
      throw new HttpError(400, 'Field "blocks" must be an array', 'VALIDATION_ERROR');
    }

    const inputs = args.blocks.map((rawBlock, index) => {
      if (!isPlainObject(rawBlock)) {
        throw new HttpError(400, `blocks[${index}] must be an object`, 'VALIDATION_ERROR');
      }
      const type = assertValidBlockType(requiredNonEmptyString(rawBlock, 'type'));
      const position = optionalNumber(rawBlock, 'position');
      if (
        rawBlock.content !== undefined &&
        rawBlock.content !== null &&
        !isPlainObject(rawBlock.content)
      ) {
        throw new HttpError(
          400,
          `blocks[${index}].content must be an object`,
          'INVALID_BLOCK_CONTENT'
        );
      }
      return {
        type,
        content: rawBlock.content,
        position,
      };
    });

    const blocks = await services.addBlocks(pageId, inputs, auth.actor);
    return { blocks };
  },

  update_block: async (args, _auth, services) => {
    const blockId = requiredNonEmptyString(args, 'block_id');
    const rawType = optionalString(args, 'type');
    const type = rawType !== undefined ? assertValidBlockType(rawType) : undefined;
    const position = optionalNumber(args, 'position');
    if (args.content !== undefined && args.content !== null && !isPlainObject(args.content)) {
      throw new HttpError(400, 'Field "content" must be an object', 'INVALID_BLOCK_CONTENT');
    }

    const block = await services.updateBlock(blockId, {
      type,
      content: args.content,
      position,
    });
    return { block };
  },

  delete_block: async (args, _auth, services) => {
    const blockId = requiredNonEmptyString(args, 'block_id');
    await services.deleteBlock(blockId);
    return { ok: true };
  },

  reorder_blocks: async (args, _auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    if (
      !Array.isArray(args.ordered_block_ids) ||
      args.ordered_block_ids.some((item) => typeof item !== 'string')
    ) {
      throw new HttpError(
        400,
        'Field "ordered_block_ids" must be an array of strings',
        'VALIDATION_ERROR'
      );
    }

    const blocks = await services.reorderBlocks(pageId, args.ordered_block_ids);
    return { blocks };
  },

  search_workspace: async (args, _auth, services) => {
    const query = requiredNonEmptyString(args, 'query');
    return services.searchWorkspace(query);
  },

  list_reminders: async (args, _auth, services) => {
    const completed = optionalBoolean(args, 'completed');
    const before = optionalString(args, 'before')?.trim() || undefined;
    const after = optionalString(args, 'after')?.trim() || undefined;
    const reminders = await services.listReminders({ completed, before, after });
    return { reminders };
  },

  list_templates: async (_args, _auth, services) => {
    const templates = await services.listPages({ onlyTemplates: true });
    return { templates };
  },

  apply_template: async (args, auth, services) => {
    const templateId = requiredNonEmptyString(args, 'template_id');
    const rawPageId = optionalString(args, 'page_id');
    const pageId = rawPageId && rawPageId.trim() !== '' ? rawPageId.trim() : undefined;
    const parentId = normalizeNullableId(optionalNullableString(args, 'parent_id'));
    const title = optionalString(args, 'title');

    return services.applyTemplate(templateId, {
      page_id: pageId,
      parent_id: parentId,
      title,
      actor: auth.actor,
    });
  },

  list_files: async (args, _auth, services) => {
    const rawPageId = normalizeNullableId(optionalNullableString(args, 'page_id'));
    const pageId = rawPageId ?? undefined;
    const files = await services.listFiles({ page_id: pageId });
    return { files };
  },

  create_or_upload_file: async (args, auth, services) => {
    const name = requiredNonEmptyString(args, 'name');
    const mimeType = optionalString(args, 'mime_type');
    const pageId = normalizeNullableId(optionalNullableString(args, 'page_id'));
    const blockId = normalizeNullableId(optionalNullableString(args, 'block_id'));
    const textContent = optionalString(args, 'text_content');
    const base64Content = optionalString(args, 'base64_content');

    const hasText = textContent !== undefined;
    const hasBase64 = base64Content !== undefined;
    if (hasText === hasBase64) {
      throw new HttpError(
        400,
        'Provide exactly one of "text_content" or "base64_content"',
        'VALIDATION_ERROR'
      );
    }

    const buffer = hasText
      ? Buffer.from(textContent, 'utf8')
      : decodeBase64Content(base64Content as string);

    const file = await services.uploadFileBuffer({
      name,
      mime_type: mimeType ?? (hasText ? 'text/plain' : 'application/octet-stream'),
      buffer,
      page_id: pageId,
      block_id: blockId,
      actor: auth.actor,
    });
    return { file };
  },

  read_file: async (args, _auth, services) => {
    const fileId = requiredNonEmptyString(args, 'file_id');
    const includeText = optionalBoolean(args, 'include_text');
    const includeBase64 = optionalBoolean(args, 'include_base64');

    const meta = await services.getFileMeta(fileId);
    const isEditable = isTextEditableFile(meta.name, meta.mime_type);
    const wantBase64 = includeBase64 === true;
    const wantText =
      includeText !== false && isEditable && !(wantBase64 && includeText !== true);

    if (!wantText && !wantBase64) {
      return {
        file: meta,
        download_path: `/api/v1/files/${meta.id}/download`,
      };
    }

    const { buffer } = await services.downloadFileBuffer(fileId);
    const payload: Record<string, unknown> = { file: meta };
    if (wantText) {
      payload.text_content = buffer.toString('utf8');
    }
    if (wantBase64) {
      payload.base64_content = buffer.toString('base64');
    }
    return payload;
  },

  edit_file: async (args, _auth, services) => {
    const fileId = requiredNonEmptyString(args, 'file_id');
    const name = optionalString(args, 'name');
    const textContent = optionalString(args, 'text_content');
    const base64Content = optionalString(args, 'base64_content');
    const mimeType = optionalString(args, 'mime_type');

    if (textContent !== undefined && base64Content !== undefined) {
      throw new HttpError(
        400,
        'Cannot specify both "text_content" and "base64_content"',
        'VALIDATION_ERROR'
      );
    }

    const buffer = base64Content !== undefined ? decodeBase64Content(base64Content) : undefined;
    const file = await services.editFile(fileId, {
      name,
      text_content: textContent,
      buffer,
      mime_type: mimeType,
    });
    return { file };
  },

  delete_file: async (args, _auth, services) => {
    const fileId = requiredNonEmptyString(args, 'file_id');
    await services.deleteFile(fileId);
    return { ok: true };
  },
};

function wrapToolResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Dispatches a single JSON-RPC 2.0 MCP request; returns null for notifications.
 */
export async function handleMcpRequest(
  payload: unknown,
  auth: AuthContext,
  services?: McpServices
): Promise<JsonRpcResponse | null> {
  const idForError = extractIdOrNull(payload);

  if (!isPlainObject(payload)) {
    return jsonRpcError(idForError, -32600, 'Invalid Request');
  }

  const hasId = 'id' in payload && payload.id !== undefined;
  if (hasId && !isValidJsonRpcId(payload.id)) {
    return jsonRpcError(null, -32600, 'Invalid Request');
  }

  if (
    payload.jsonrpc !== '2.0' ||
    typeof payload.method !== 'string' ||
    payload.method.length === 0
  ) {
    return jsonRpcError(idForError, -32600, 'Invalid Request');
  }

  if (
    'params' in payload &&
    payload.params !== undefined &&
    !isPlainObject(payload.params) &&
    !Array.isArray(payload.params)
  ) {
    return jsonRpcError(idForError, -32600, 'Invalid Request');
  }

  // Notifications carry no id and expect no JSON-RPC response body.
  if (!hasId) {
    return null;
  }

  const id = payload.id as JsonRpcId;
  const { method, params } = payload;

  if (method === 'initialize') {
    if (params !== undefined && !isPlainObject(params)) {
      return jsonRpcError(id, -32602, 'Invalid params');
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'second-brain-mcp', version: '1.0.0' },
      },
    };
  }

  if (method === 'ping') {
    if (params !== undefined && !isPlainObject(params)) {
      return jsonRpcError(id, -32602, 'Invalid params');
    }
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    if (params !== undefined && !isPlainObject(params)) {
      return jsonRpcError(id, -32602, 'Invalid params');
    }
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  }

  if (method === 'tools/call') {
    if (!isPlainObject(params) || typeof params.name !== 'string' || params.name.trim() === '') {
      return jsonRpcError(id, -32602, 'Invalid params: tool "name" is required');
    }

    const handler = Object.prototype.hasOwnProperty.call(TOOL_HANDLERS, params.name)
      ? TOOL_HANDLERS[params.name]
      : undefined;
    if (!handler) {
      return jsonRpcError(id, -32601, `Unknown tool: ${params.name}`);
    }

    if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
      return jsonRpcError(id, -32602, 'Invalid params: "arguments" must be an object');
    }

    const args = (params.arguments ?? {}) as Record<string, unknown>;
    const resolved = resolveServices(services);

    try {
      const data = await handler(args, auth, resolved);
      return {
        jsonrpc: '2.0',
        id,
        result: wrapToolResult(data),
      };
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status === 400) {
          return jsonRpcError(
            id,
            -32602,
            err.message,
            err.code ? { code: err.code } : undefined
          );
        }
        return {
          jsonrpc: '2.0',
          id,
          result: wrapToolResult({ error: err.message, code: err.code }, true),
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: wrapToolResult(
          { error: err instanceof Error ? err.message : 'Internal error', code: 'INTERNAL_ERROR' },
          true
        ),
      };
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

/**
 * Handles a stateless Streamable HTTP MCP POST request with authentication and JSON parse errors.
 */
export async function handleMcpHttpPost(
  req: Request,
  deps?: {
    authenticate?: (req: Request) => Promise<AuthContext>;
    services?: McpServices;
  }
): Promise<Response> {
  try {
    const authenticate = deps?.authenticate ?? ((r: Request) => requireAuth(r));
    const auth = await authenticate(req);

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return Response.json(jsonRpcError(null, -32700, 'Parse error'), { status: 400 });
    }

    const response = await handleMcpRequest(payload, auth, deps?.services);
    if (response === null) {
      return new Response(null, { status: 202 });
    }

    return Response.json(response);
  } catch (err) {
    return jsonError(err);
  }
}
