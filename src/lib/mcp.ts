import { jsonError, requireAuth } from './auth';
import { createComment, deleteComment, listComments, resolveComment } from './comments';
import { createTask, deleteTask, listTasks, updateTask } from './tasks';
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
  TASK_PRIORITIES,
  TASK_STATUSES,
  isTextEditableFile,
  type AuthContext,
  type BlockType,
  type DatabaseFilter,
  type DatabaseSort,
  type TaskPriority,
  type TaskStatus,
} from './types';
import {
  addBlocks,
  applyTemplate,
  createDatabaseItem,
  createPage,
  createPagesBulk,
  deleteBlock,
  deletePage,
  getPageWithBlocks,
  listActivity,
  listFavoritePages,
  listPages,
  listReminders,
  listTrash,
  movePage,
  purgePage,
  queryDatabaseItems,
  reorderBlocks,
  restorePage,
  searchWorkspace,
  setPageFavorite,
  updateBlock,
  updatePage,
  updatePageProperties,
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

export type McpToolProfile = 'standard' | 'gemini';

export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

export const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version',
};

export function getPublicOrigin(req: Request): string {
  const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = fwdHost || req.headers.get('host')?.split(',')[0]?.trim();
  if (host) {
    const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const fallbackProto = new URL(req.url).protocol.replace(':', '');
    const proto = fwdProto || fallbackProto || 'https';
    return `${proto}://${host}`;
  }
  return new URL(req.url).origin;
}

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
  /** Moves the page to Trash. The return value is ignored. */
  deletePage?: (pageId: string, db?: undefined, actor?: string) => Promise<unknown>;
  listTrash?: typeof listTrash;
  restorePage?: typeof restorePage;
  purgePage?: typeof purgePage;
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
  queryDatabaseItems?: typeof queryDatabaseItems;
  createDatabaseItem?: typeof createDatabaseItem;
  updatePageProperties?: typeof updatePageProperties;
  listActivity?: typeof listActivity;
  movePage?: typeof movePage;
  setPageFavorite?: typeof setPageFavorite;
  listFavoritePages?: typeof listFavoritePages;
  listTasks?: typeof listTasks;
  createTask?: typeof createTask;
  updateTask?: typeof updateTask;
  deleteTask?: typeof deleteTask;
  listComments?: typeof listComments;
  createComment?: typeof createComment;
  resolveComment?: typeof resolveComment;
  deleteComment?: typeof deleteComment;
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
    description:
      'Create a new page in the workspace. Set parent_id to create it as a sub-page; pages can be nested to any depth.',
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
    description:
      'Create a nested tree of pages, child pages, and blocks in one call. Children can be nested to any depth.',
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
    description:
      'Update page metadata (title, icon, parent_id, template/archived status, position). parent_id moves the page under any other page at any depth (null = top level); moving a page under itself or one of its own sub-pages fails with CYCLIC_HIERARCHY. Setting archived=true moves the page to Trash; archived=false restores it.',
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
    description:
      'Move a page and its child pages to Trash (recoverable for 30 days with restore_page). Use delete_page_permanently to erase it for good.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'list_trash',
    description:
      'List top-level pages in Trash, newest first, with title, deleted_at, deleted_by and the page they were in. Pages in Trash for over 30 days are deleted automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Only items whose title contains this text.' },
      },
    },
  },
  {
    name: 'restore_page',
    description:
      'Restore a page from Trash together with the sub-pages trashed with it. If its parent is still in Trash it is restored to the top level.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'delete_page_permanently',
    description:
      'Permanently delete a page that is in Trash, with its sub-pages and blocks. This cannot be undone.',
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
  {
    name: 'query_database',
    description: 'Query items inside a project database page with optional filters, sorts, and search.',
    inputSchema: {
      type: 'object',
      properties: {
        database_id: { type: 'string' },
        filters: { type: 'array', items: { type: 'object' } },
        sorts: { type: 'array', items: { type: 'object' } },
        search: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['database_id'],
    },
  },
  {
    name: 'create_database_item',
    description: 'Create a new item page inside a project database with typed properties and optional blocks.',
    inputSchema: {
      type: 'object',
      properties: {
        database_id: { type: 'string' },
        title: { type: 'string' },
        icon: { type: ['string', 'null'] },
        properties: { type: 'object' },
        blocks: { type: 'array', items: BLOCK_INPUT_SCHEMA },
      },
      required: ['database_id', 'title'],
    },
  },
  {
    name: 'update_item_properties',
    description: 'Atomically patch typed properties on a database item page without rewriting blocks.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        properties: { type: 'object' },
      },
      required: ['page_id', 'properties'],
    },
  },
  {
    name: 'list_activity',
    description: 'List recent human and AI agent mutations from the workspace activity log.',
    inputSchema: {
      type: 'object',
      properties: {
        entity_id: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'move_page',
    description:
      'Move a page under another page (any depth) or to the top level (parent_id null). Without position the page is appended after the new parent\'s existing children. Moving a page under itself or one of its own sub-pages fails with CYCLIC_HIERARCHY.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        parent_id: { type: ['string', 'null'], description: 'New parent page UUID, or null for the top level.' },
        position: { type: 'number', description: 'Order among the new siblings (lower comes first).' },
      },
      required: ['page_id', 'parent_id'],
    },
  },
  {
    name: 'set_favorite',
    description:
      'Add a page to the workspace Favorites (favorite=true) shown at the top of the sidebar, or remove it (favorite=false). Idempotent.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        favorite: { type: 'boolean' },
      },
      required: ['page_id', 'favorite'],
    },
  },
  {
    name: 'list_favorites',
    description: 'List favorite pages (not in Trash), oldest favorite first.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'list_tasks',
    description: 'List global workspace tasks (Kanban + Calendar), independent of pages.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...TASK_STATUSES] },
        priority: { type: 'string', enum: [...TASK_PRIORITIES] },
        assignee_email: { type: 'string' },
        q: { type: 'string' },
      },
    },
  },
  {
    name: 'create_task',
    description: 'Create a global workspace task on the Kanban board & Calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        status: { type: 'string', enum: [...TASK_STATUSES] },
        priority: { type: 'string', enum: [...TASK_PRIORITIES] },
        assignee_email: { type: ['string', 'null'] },
        start_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
        due_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
        tags: { type: 'array', items: { type: 'string' } },
        linked_page_id: { type: ['string', 'null'] },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update a global workspace task.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        status: { type: 'string', enum: [...TASK_STATUSES] },
        priority: { type: 'string', enum: [...TASK_PRIORITIES] },
        assignee_email: { type: ['string', 'null'] },
        start_date: { type: ['string', 'null'] },
        due_date: { type: ['string', 'null'] },
        position: { type: 'number' },
        tags: { type: 'array', items: { type: 'string' } },
        linked_page_id: { type: ['string', 'null'] },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a global workspace task.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'list_comments',
    description: 'List comments on a workspace page.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        include_resolved: { type: 'boolean' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'create_comment',
    description: 'Create a comment on a workspace page or block.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string' },
        block_id: { type: ['string', 'null'] },
        body: { type: 'string' },
      },
      required: ['page_id', 'body'],
    },
  },
  {
    name: 'resolve_comment',
    description: 'Resolve or reopen a comment on a page.',
    inputSchema: {
      type: 'object',
      properties: {
        comment_id: { type: 'string' },
        resolved: { type: 'boolean' },
      },
      required: ['comment_id', 'resolved'],
    },
  },
  {
    name: 'delete_comment',
    description: 'Delete a comment.',
    inputSchema: {
      type: 'object',
      properties: {
        comment_id: { type: 'string' },
      },
      required: ['comment_id'],
    },
  },
];

const GEMINI_BLOCK_CONTENT_SCHEMA = {
  type: 'object',
  description: 'Block content fields depending on block type (e.g. text, checked, title, body, icon, language, file_id, child_page_id, database_id).',
  properties: {
    text: { type: 'string' },
    checked: { type: 'boolean' },
    title: { type: 'string' },
    body: { type: 'string' },
    open: { type: 'boolean' },
    icon: { type: 'string' },
    language: { type: 'string' },
    file_id: { type: 'string' },
    child_page_id: { type: 'string' },
    database_id: { type: 'string' },
    view_id: { type: 'string' },
    due_at: { type: 'string' },
    completed: { type: 'boolean' },
    note: { type: 'string' },
  },
};

const GEMINI_DATABASE_PROPS_SCHEMA = {
  type: 'object',
  description: 'Database item property values keyed by property id, or pass property keys as a JSON object.',
  properties: {
    status: { type: 'string' },
    priority: { type: 'string' },
    assignee: { type: 'string' },
    due_date: { type: 'string' },
    url: { type: 'string' },
    notes: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

function sanitizeSchemaForGemini(node: unknown, propName?: string): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeSchemaForGemini(item));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }

  const record = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(record)) {
    if (key === 'additionalProperties' || key === '$schema') {
      continue;
    }
    if (key === 'type' && Array.isArray(val)) {
      const nonNull = val.filter((v): v is string => typeof v === 'string' && v !== 'null');
      out.type = nonNull[0] ?? 'string';
      continue;
    }
    if (key === 'properties' && val && typeof val === 'object' && !Array.isArray(val)) {
      const cleanProps: Record<string, unknown> = {};
      for (const [pKey, pVal] of Object.entries(val as Record<string, unknown>)) {
        cleanProps[pKey] = sanitizeSchemaForGemini(pVal, pKey);
      }
      out.properties = cleanProps;
      continue;
    }
    out[key] = sanitizeSchemaForGemini(val, key === 'items' ? propName : undefined);
  }

  // Google Gemini FunctionDeclaration rejects OBJECT schemas with missing or empty properties.
  if (out.type === 'object') {
    const existingProps =
      out.properties && typeof out.properties === 'object'
        ? Object.keys(out.properties as Record<string, unknown>)
        : [];
    if (existingProps.length === 0) {
      if (propName === 'content') {
        return GEMINI_BLOCK_CONTENT_SCHEMA;
      }
      if (propName === 'properties') {
        return GEMINI_DATABASE_PROPS_SCHEMA;
      }
      if (propName === 'filters') {
        out.properties = {
          property_id: { type: 'string' },
          operator: {
            type: 'string',
            enum: ['equals', 'not_equals', 'contains', 'is_empty', 'is_not_empty', 'before', 'after'],
          },
          value: { type: 'string' },
        };
      } else if (propName === 'sorts') {
        out.properties = {
          property_id: { type: 'string' },
          direction: { type: 'string', enum: ['asc', 'desc'] },
        };
      } else if (propName === 'pages') {
        out.properties = {
          title: { type: 'string' },
          icon: { type: 'string' },
          is_template: { type: 'boolean' },
          blocks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: [...BLOCK_TYPES] },
                content: GEMINI_BLOCK_CONTENT_SCHEMA,
                position: { type: 'number' },
              },
              required: ['type'],
            },
          },
        };
      }
    }
  }

  return out;
}

const GEMINI_MCP_TOOLS: McpToolDefinition[] = MCP_TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: sanitizeSchemaForGemini(tool.inputSchema) as McpToolDefinition['inputSchema'],
}));

export function getMcpTools(profile: McpToolProfile = 'standard'): McpToolDefinition[] {
  return profile === 'gemini' ? GEMINI_MCP_TOOLS : MCP_TOOLS;
}

export function resolveMcpToolProfile(
  req: Request,
  auth?: AuthContext,
  explicit?: McpToolProfile
): McpToolProfile {
  if (explicit) return explicit;
  try {
    const url = new URL(req.url);
    const param = (url.searchParams.get('profile') ?? url.searchParams.get('compat') ?? url.searchParams.get('client') ?? '').toLowerCase();
    if (param === 'gemini') return 'gemini';
    if (param === 'standard' || param === 'claude' || param === 'agy' || param === 'antigravity') {
      return 'standard';
    }
    if (url.pathname.toLowerCase().endsWith('/gemini')) return 'gemini';
  } catch {
    // Ignore malformed URL.
  }

  const ua = req.headers.get('user-agent') ?? '';
  if (/\b(gemini|google|vertex)\b/i.test(ua)) return 'gemini';
  if (auth?.actor && /\bgemini\b/i.test(auth.actor)) return 'gemini';

  return 'standard';
}

function parseMaybeObject(val: unknown, fieldName: string): Record<string, unknown> {
  if (isPlainObject(val)) return val;
  if (typeof val === 'string' && val.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(val);
      if (isPlainObject(parsed)) return parsed;
    } catch {
      // Fall through to validation error.
    }
  }
  throw new HttpError(400, `Field "${fieldName}" must be an object`, 'VALIDATION_ERROR');
}

function resolveServices(overrides?: McpServices): ResolvedMcpServices {
  return {
    listPages: overrides?.listPages ?? listPages,
    getPageWithBlocks: overrides?.getPageWithBlocks ?? getPageWithBlocks,
    createPage: overrides?.createPage ?? createPage,
    createPagesBulk: overrides?.createPagesBulk ?? createPagesBulk,
    updatePage: overrides?.updatePage ?? updatePage,
    deletePage: overrides?.deletePage ?? deletePage,
    listTrash: overrides?.listTrash ?? listTrash,
    restorePage: overrides?.restorePage ?? restorePage,
    purgePage: overrides?.purgePage ?? purgePage,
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
    queryDatabaseItems: overrides?.queryDatabaseItems ?? queryDatabaseItems,
    createDatabaseItem: overrides?.createDatabaseItem ?? createDatabaseItem,
    updatePageProperties: overrides?.updatePageProperties ?? updatePageProperties,
    listActivity: overrides?.listActivity ?? listActivity,
    movePage: overrides?.movePage ?? movePage,
    setPageFavorite: overrides?.setPageFavorite ?? setPageFavorite,
    listFavoritePages: overrides?.listFavoritePages ?? listFavoritePages,
    listTasks: overrides?.listTasks ?? listTasks,
    createTask: overrides?.createTask ?? createTask,
    updateTask: overrides?.updateTask ?? updateTask,
    deleteTask: overrides?.deleteTask ?? deleteTask,
    listComments: overrides?.listComments ?? listComments,
    createComment: overrides?.createComment ?? createComment,
    resolveComment: overrides?.resolveComment ?? resolveComment,
    deleteComment: overrides?.deleteComment ?? deleteComment,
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
    const coverUrl = optionalNullableString(args, 'cover_url');
    const coverPosition = optionalNumber(args, 'cover_position');
    const pageSettings =
      args.page_settings && typeof args.page_settings === 'object' && !Array.isArray(args.page_settings)
        ? (args.page_settings as Record<string, unknown>)
        : undefined;
    const parentId = normalizeNullableId(optionalNullableString(args, 'parent_id'));
    const isTemplate = optionalBoolean(args, 'is_template');
    const archived = optionalBoolean(args, 'archived');
    const position = optionalNumber(args, 'position');

    const page = await services.updatePage(pageId, {
      title,
      icon,
      cover_url: coverUrl,
      cover_position: coverPosition,
      page_settings: pageSettings as import('./types').PageSettings | undefined,
      parent_id: parentId,
      is_template: isTemplate,
      archived,
      position,
    });
    return { page };
  },

  move_page: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    if (args.parent_id === undefined) {
      throw new HttpError(400, 'Field "parent_id" is required (use null for the top level)', 'VALIDATION_ERROR');
    }
    const parentId = normalizeNullableId(optionalNullableString(args, 'parent_id')) ?? null;
    const position = optionalNumber(args, 'position');
    const page = await services.movePage(pageId, {
      parent_id: parentId,
      position,
      actor: auth.actor,
    });
    return { page };
  },

  set_favorite: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    const favorite = optionalBoolean(args, 'favorite');
    if (favorite === undefined) {
      throw new HttpError(400, 'Field "favorite" is required and must be a boolean', 'VALIDATION_ERROR');
    }
    const page = await services.setPageFavorite(pageId, favorite, auth.actor);
    return { page };
  },

  list_favorites: async (_args, _auth, services) => {
    const pages = await services.listFavoritePages();
    return { pages };
  },

  list_tasks: async (args, _auth, services) => {
    const status = optionalString(args, 'status') as TaskStatus | undefined;
    const priority = optionalString(args, 'priority') as TaskPriority | undefined;
    const assigneeEmail = optionalString(args, 'assignee_email');
    const q = optionalString(args, 'q');
    const tasks = await services.listTasks({
      status,
      priority,
      assignee_email: assigneeEmail,
      q,
    });
    return { tasks };
  },

  create_task: async (args, auth, services) => {
    const title = requiredNonEmptyString(args, 'title');
    const task = await services.createTask({
      title,
      description: optionalString(args, 'description'),
      status: optionalString(args, 'status') as TaskStatus | undefined,
      priority: optionalString(args, 'priority') as TaskPriority | undefined,
      assignee_email: optionalNullableString(args, 'assignee_email'),
      start_date: optionalNullableString(args, 'start_date'),
      due_date: optionalNullableString(args, 'due_date'),
      tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
      linked_page_id: optionalNullableString(args, 'linked_page_id'),
      actor: auth.actor,
    });
    return { task };
  },

  update_task: async (args, auth, services) => {
    const taskId = requiredNonEmptyString(args, 'task_id');
    const task = await services.updateTask(taskId, {
      title: optionalString(args, 'title'),
      description: optionalString(args, 'description'),
      status: optionalString(args, 'status') as TaskStatus | undefined,
      priority: optionalString(args, 'priority') as TaskPriority | undefined,
      assignee_email: optionalNullableString(args, 'assignee_email'),
      start_date: optionalNullableString(args, 'start_date'),
      due_date: optionalNullableString(args, 'due_date'),
      position: optionalNumber(args, 'position'),
      tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
      linked_page_id: optionalNullableString(args, 'linked_page_id'),
      actor: auth.actor,
    });
    return { task };
  },

  delete_task: async (args, _auth, services) => {
    const taskId = requiredNonEmptyString(args, 'task_id');
    await services.deleteTask(taskId);
    return { ok: true };
  },

  list_comments: async (args, _auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    const includeResolved = optionalBoolean(args, 'include_resolved');
    const comments = await services.listComments(pageId, { includeResolved });
    return { comments };
  },

  create_comment: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    const body = requiredNonEmptyString(args, 'body');
    const blockId = optionalNullableString(args, 'block_id');
    const comment = await services.createComment({
      page_id: pageId,
      block_id: blockId,
      body,
      author_email: auth.actor,
    });
    return { comment };
  },

  resolve_comment: async (args, _auth, services) => {
    const commentId = requiredNonEmptyString(args, 'comment_id');
    const resolved = optionalBoolean(args, 'resolved');
    if (resolved === undefined) {
      throw new HttpError(400, 'Field "resolved" is required and must be a boolean', 'VALIDATION_ERROR');
    }
    const comment = await services.resolveComment(commentId, resolved);
    return { comment };
  },

  delete_comment: async (args, _auth, services) => {
    const commentId = requiredNonEmptyString(args, 'comment_id');
    await services.deleteComment(commentId);
    return { ok: true };
  },

  delete_page: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    await services.deletePage(pageId, undefined, auth.actor);
    return { ok: true };
  },

  list_trash: async (args, _auth, services) => {
    const query = optionalString(args, 'query');
    const items = await services.listTrash({ query });
    return { items };
  },

  restore_page: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    const page = await services.restorePage(pageId, undefined, auth.actor);
    return { page };
  },

  delete_page_permanently: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    await services.purgePage(pageId, undefined, auth.actor);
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
    const content =
      args.content !== undefined && args.content !== null
        ? parseMaybeObject(args.content, 'content')
        : undefined;

    const block = await services.updateBlock(blockId, {
      type,
      content,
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

  query_database: async (args, _auth, services) => {
    const databaseId = requiredNonEmptyString(args, 'database_id');
    const search = optionalString(args, 'search');
    const limit = optionalNumber(args, 'limit');
    const filters = Array.isArray(args.filters) ? (args.filters as DatabaseFilter[]) : undefined;
    const sorts = Array.isArray(args.sorts) ? (args.sorts as DatabaseSort[]) : undefined;
    return services.queryDatabaseItems(databaseId, { filters, sorts, search, limit });
  },

  create_database_item: async (args, auth, services) => {
    const databaseId = requiredNonEmptyString(args, 'database_id');
    const title = requiredNonEmptyString(args, 'title');
    const icon = optionalNullableString(args, 'icon');
    const properties =
      args.properties !== undefined && args.properties !== null
        ? parseMaybeObject(args.properties, 'properties')
        : undefined;
    const blocks = Array.isArray(args.blocks)
      ? args.blocks.map((raw, idx) => {
          if (!isPlainObject(raw)) {
            throw new HttpError(400, `blocks[${idx}] must be an object`, 'VALIDATION_ERROR');
          }
          const type = requiredNonEmptyString(raw, 'type') as BlockType;
          if (!BLOCK_TYPE_SET.has(type)) {
            throw new HttpError(400, `Unknown block type: ${type}`, 'INVALID_BLOCK_TYPE');
          }
          return {
            type,
            content: isPlainObject(raw.content) ? raw.content : {},
            position: optionalNumber(raw, 'position'),
          };
        })
      : undefined;
    return services.createDatabaseItem(databaseId, {
      title,
      icon,
      properties,
      blocks,
      actor: auth.actor,
    });
  },

  update_item_properties: async (args, auth, services) => {
    const pageId = requiredNonEmptyString(args, 'page_id');
    const props = parseMaybeObject(args.properties, 'properties');
    const page = await services.updatePageProperties(pageId, props, auth.actor);
    return { page };
  },

  list_activity: async (args, _auth, services) => {
    const entityId = optionalString(args, 'entity_id');
    const limit = optionalNumber(args, 'limit');
    const entries = await services.listActivity({ entity_id: entityId, limit });
    return { entries };
  },
};

function wrapToolResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  };
}

export async function handleMcpRequest(
  payload: unknown,
  auth: AuthContext,
  services?: McpServices,
  options?: { toolProfile?: McpToolProfile }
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

  if (!hasId) {
    return null;
  }

  const id = payload.id as JsonRpcId;
  const { method, params } = payload;

  if (method === 'initialize') {
    if (params !== undefined && !isPlainObject(params)) {
      return jsonRpcError(id, -32602, 'Invalid params');
    }
    const requestedVersion =
      isPlainObject(params) && typeof params.protocolVersion === 'string'
        ? params.protocolVersion.trim()
        : '';
    const negotiatedVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(
      requestedVersion
    )
      ? requestedVersion
      : '2025-03-26';

    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: negotiatedVersion,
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
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: getMcpTools(options?.toolProfile ?? 'standard') },
    };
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

export async function handleMcpHttpPost(
  req: Request,
  deps?: {
    authenticate?: (req: Request) => Promise<AuthContext>;
    services?: McpServices;
    toolProfile?: McpToolProfile;
    resourceMetadataPath?: string;
  }
): Promise<Response> {
  const origin = getPublicOrigin(req);
  const metadataPath = deps?.resourceMetadataPath ?? '/.well-known/oauth-protected-resource';
  const reqProtocolHeader = req.headers.get('mcp-protocol-version')?.trim();
  const baseHeaders: Record<string, string> = {
    ...MCP_CORS_HEADERS,
    ...(reqProtocolHeader ? { 'MCP-Protocol-Version': reqProtocolHeader } : {}),
  };

  try {
    const authenticate = deps?.authenticate ?? ((r: Request) => requireAuth(r));
    const auth = await authenticate(req);
    const toolProfile = resolveMcpToolProfile(req, auth, deps?.toolProfile);

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return Response.json(jsonRpcError(null, -32700, 'Parse error'), {
        status: 400,
        headers: baseHeaders,
      });
    }

    if (Array.isArray(payload)) {
      if (payload.length === 0) {
        return Response.json(jsonRpcError(null, -32600, 'Invalid Request'), {
          status: 400,
          headers: baseHeaders,
        });
      }
      const batchResults = (
        await Promise.all(
          payload.map((entry) =>
            handleMcpRequest(entry, auth, deps?.services, { toolProfile })
          )
        )
      ).filter((r): r is JsonRpcResponse => r !== null);

      if (batchResults.length === 0) {
        return new Response(null, { status: 202, headers: baseHeaders });
      }
      return Response.json(batchResults, { headers: baseHeaders });
    }

    const response = await handleMcpRequest(payload, auth, deps?.services, { toolProfile });
    if (response === null) {
      return new Response(null, { status: 202, headers: baseHeaders });
    }

    const responseHeaders = { ...baseHeaders };
    if (
      'result' in response &&
      isPlainObject(response.result) &&
      typeof response.result.protocolVersion === 'string'
    ) {
      responseHeaders['MCP-Protocol-Version'] = response.result.protocolVersion;
    }

    return Response.json(response, { headers: responseHeaders });
  } catch (err) {
    if (err instanceof HttpError && err.status === 401) {
      return Response.json(
        { error: err.message, code: err.code },
        {
          status: 401,
          headers: {
            ...baseHeaders,
            'WWW-Authenticate': `Bearer resource_metadata="${origin}${metadataPath}"`,
          },
        }
      );
    }
    const errRes = jsonError(err);
    for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) {
      errRes.headers.set(k, v);
    }
    return errRes;
  }
}

export async function handleMcpHttpGet(
  req?: Request,
  opts?: {
    resourceMetadataPath?: string;
    authenticate?: (req: Request) => Promise<AuthContext>;
  }
): Promise<Response> {
  if (req && !req.headers.get('authorization')?.trim()) {
    const origin = getPublicOrigin(req);
    const metadataPath = opts?.resourceMetadataPath ?? '/.well-known/oauth-protected-resource';
    return Response.json(
      { error: 'Authentication required', code: 'UNAUTHORIZED' },
      {
        status: 401,
        headers: {
          ...MCP_CORS_HEADERS,
          'WWW-Authenticate': `Bearer resource_metadata="${origin}${metadataPath}"`,
        },
      }
    );
  }

  const accept = req?.headers.get('accept')?.toLowerCase() ?? '';
  if (req && accept.includes('text/event-stream')) {
    const origin = getPublicOrigin(req);
    const metadataPath = opts?.resourceMetadataPath ?? '/.well-known/oauth-protected-resource';
    try {
      const authenticate = opts?.authenticate ?? ((r: Request) => requireAuth(r));
      await authenticate(req);
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) {
        return Response.json(
          { error: err.message, code: err.code },
          {
            status: 401,
            headers: {
              ...MCP_CORS_HEADERS,
              'WWW-Authenticate': `Bearer resource_metadata="${origin}${metadataPath}"`,
            },
          }
        );
      }
      return jsonError(err);
    }

    const endpointPath = new URL(req.url).pathname || '/api/mcp';
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`event: endpoint\ndata: ${endpointPath}\n\n`));
        const keepalive = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(': keepalive\n\n'));
          } catch {
            clearInterval(keepalive);
          }
        }, 10000);
        const closeTimer = setTimeout(() => {
          clearInterval(keepalive);
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
        }, 25000);
        req.signal?.addEventListener('abort', () => {
          clearInterval(keepalive);
          clearTimeout(closeTimer);
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
        });
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...MCP_CORS_HEADERS,
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  }

  return Response.json(
    {
      error: 'Method Not Allowed',
      info: 'Stateless Streamable HTTP MCP transport; send JSON-RPC 2.0 requests via POST.',
    },
    {
      status: 405,
      headers: {
        ...MCP_CORS_HEADERS,
        Allow: 'POST',
      },
    }
  );
}

export function handleMcpHttpDelete(): Response {
  return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
}

export function handleMcpHttpOptions(): Response {
  return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
}
