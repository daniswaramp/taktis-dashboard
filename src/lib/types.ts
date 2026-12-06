export const BLOCK_TYPES = [
  'paragraph',
  'heading_1',
  'heading_2',
  'heading_3',
  'bullet_list',
  'numbered_list',
  'todo',
  'toggle',
  'quote',
  'callout',
  'code',
  'divider',
  'child_page',
  'kanban',
  'reminder',
  'file',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export interface Page {
  id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  is_template: boolean;
  archived: boolean;
  position: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Block {
  id: string;
  page_id: string;
  type: BlockType;
  position: number;
  content: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface KanbanCard {
  id: string;
  title: string;
  description?: string;
  tags?: string[];
  due_date?: string | null;
}

export interface KanbanColumn {
  id: string;
  title: string;
  cards: KanbanCard[];
}

export interface KanbanContent {
  title: string;
  columns: KanbanColumn[];
}

export interface ReminderContent {
  title: string;
  due_at: string | null;
  completed: boolean;
  note?: string;
}

export interface FileRecord {
  id: string;
  page_id: string | null;
  block_id: string | null;
  name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  key_hash?: string;
  created_by: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface BulkPageInput {
  parent_id?: string | null;
  title: string;
  icon?: string | null;
  is_template?: boolean;
  position?: number;
  blocks?: Array<{
    type: BlockType;
    content?: Record<string, unknown>;
    position?: number;
  }>;
  children?: BulkPageInput[];
}

export interface AuthContext {
  kind: 'user' | 'api_key';
  actor: string;
  keyId?: string;
}

export class HttpError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

const BLOCK_TYPE_SET: ReadonlySet<string> = new Set(BLOCK_TYPES);

function asPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `${label} must be an object`, 'INVALID_BLOCK_CONTENT');
  }
  return value as Record<string, unknown>;
}

function readOptionalString(
  obj: Record<string, unknown>,
  key: string,
  fallback: string
): string {
  const val = obj[key];
  if (val === undefined || val === null) {
    return fallback;
  }
  if (typeof val !== 'string') {
    throw new HttpError(400, `Field "${key}" must be a string`, 'INVALID_BLOCK_CONTENT');
  }
  return val;
}

function readOptionalBoolean(
  obj: Record<string, unknown>,
  key: string,
  fallback: boolean
): boolean {
  const val = obj[key];
  if (val === undefined || val === null) {
    return fallback;
  }
  if (typeof val !== 'boolean') {
    throw new HttpError(400, `Field "${key}" must be a boolean`, 'INVALID_BLOCK_CONTENT');
  }
  return val;
}

function validateKanbanCard(raw: unknown): KanbanCard {
  const card = asPlainObject(raw, 'Kanban card');
  const id = readOptionalString(card, 'id', '').trim() || crypto.randomUUID();
  const title = readOptionalString(card, 'title', '');
  const normalized: KanbanCard = { id, title };

  if (card.description !== undefined && card.description !== null) {
    if (typeof card.description !== 'string') {
      throw new HttpError(400, 'Kanban card description must be a string', 'INVALID_BLOCK_CONTENT');
    }
    normalized.description = card.description;
  }

  if (card.tags !== undefined && card.tags !== null) {
    if (!Array.isArray(card.tags) || card.tags.some((t) => typeof t !== 'string')) {
      throw new HttpError(400, 'Kanban card tags must be an array of strings', 'INVALID_BLOCK_CONTENT');
    }
    normalized.tags = card.tags;
  }

  if (card.due_date !== undefined) {
    if (card.due_date !== null && typeof card.due_date !== 'string') {
      throw new HttpError(400, 'Kanban card due_date must be a string or null', 'INVALID_BLOCK_CONTENT');
    }
    normalized.due_date = card.due_date;
  }

  return normalized;
}

function validateKanbanContent(obj: Record<string, unknown>): Record<string, unknown> {
  const title = readOptionalString(obj, 'title', 'Board');
  const rawColumns = obj.columns === undefined ? [] : obj.columns;
  if (!Array.isArray(rawColumns)) {
    throw new HttpError(400, 'Kanban columns must be an array', 'INVALID_BLOCK_CONTENT');
  }

  const columns: KanbanColumn[] = rawColumns.map((rawCol) => {
    const col = asPlainObject(rawCol, 'Kanban column');
    const id = readOptionalString(col, 'id', '').trim() || crypto.randomUUID();
    const colTitle = readOptionalString(col, 'title', 'Column');
    const rawCards = col.cards === undefined ? [] : col.cards;
    if (!Array.isArray(rawCards)) {
      throw new HttpError(400, 'Kanban column cards must be an array', 'INVALID_BLOCK_CONTENT');
    }
    return {
      id,
      title: colTitle,
      cards: rawCards.map(validateKanbanCard),
    };
  });

  return { title, columns };
}

function validateReminderContent(obj: Record<string, unknown>): Record<string, unknown> {
  const title = readOptionalString(obj, 'title', '');
  const completed = readOptionalBoolean(obj, 'completed', false);

  let dueAt: string | null = null;
  if (obj.due_at !== undefined && obj.due_at !== null) {
    if (typeof obj.due_at !== 'string') {
      throw new HttpError(400, 'Reminder due_at must be a string or null', 'INVALID_BLOCK_CONTENT');
    }
    const trimmed = obj.due_at.trim();
    if (trimmed !== '') {
      if (Number.isNaN(Date.parse(trimmed))) {
        throw new HttpError(400, 'Reminder due_at must be a valid date string', 'INVALID_BLOCK_CONTENT');
      }
      dueAt = trimmed;
    }
  }

  const result: Record<string, unknown> = {
    title,
    due_at: dueAt,
    completed,
  };

  if (obj.note !== undefined && obj.note !== null) {
    if (typeof obj.note !== 'string') {
      throw new HttpError(400, 'Reminder note must be a string', 'INVALID_BLOCK_CONTENT');
    }
    result.note = obj.note;
  }

  return result;
}

/**
 * Validates and normalizes JSONB block content for a given block type.
 */
export function validateBlockContent(
  type: BlockType,
  content: unknown
): Record<string, unknown> {
  if (typeof type !== 'string' || !BLOCK_TYPE_SET.has(type)) {
    throw new HttpError(400, `Unknown block type: ${String(type)}`, 'INVALID_BLOCK_TYPE');
  }

  const obj = asPlainObject(content, 'Block content');

  switch (type) {
    case 'paragraph':
    case 'heading_1':
    case 'heading_2':
    case 'heading_3':
    case 'bullet_list':
    case 'numbered_list':
    case 'quote':
      return { text: readOptionalString(obj, 'text', '') };
    case 'todo':
      return {
        text: readOptionalString(obj, 'text', ''),
        checked: readOptionalBoolean(obj, 'checked', false),
      };
    case 'toggle':
      return {
        title: readOptionalString(obj, 'title', ''),
        body: readOptionalString(obj, 'body', ''),
        open: readOptionalBoolean(obj, 'open', false),
      };
    case 'callout':
      return {
        text: readOptionalString(obj, 'text', ''),
        icon: readOptionalString(obj, 'icon', '💡'),
      };
    case 'code':
      return {
        text: readOptionalString(obj, 'text', ''),
        language: readOptionalString(obj, 'language', 'plaintext'),
      };
    case 'divider':
      return {};
    case 'child_page': {
      const childPageId = readOptionalString(obj, 'child_page_id', '').trim();
      if (!childPageId) {
        throw new HttpError(
          400,
          'child_page block requires a non-empty child_page_id',
          'INVALID_BLOCK_CONTENT'
        );
      }
      return { child_page_id: childPageId };
    }
    case 'file': {
      if (obj.file_id === undefined || obj.file_id === null) {
        return { file_id: null };
      }
      if (typeof obj.file_id !== 'string') {
        throw new HttpError(400, 'file_id must be a string or null', 'INVALID_BLOCK_CONTENT');
      }
      return { file_id: obj.file_id.trim() || null };
    }
    case 'kanban':
      return validateKanbanContent(obj);
    case 'reminder':
      return validateReminderContent(obj);
  }
}

const TEXT_EDITABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'jsonc',
  'csv',
  'tsv',
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'yml',
  'yaml',
  'sql',
  'html',
  'htm',
  'css',
  'scss',
  'xml',
  'sh',
  'bash',
  'zsh',
  'env',
  'toml',
  'ini',
  'cfg',
  'conf',
  'log',
  'rs',
  'go',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'rb',
  'php',
]);

const TEXT_EDITABLE_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
  'application/sql',
  'application/x-sh',
  'application/toml',
]);

/**
 * Returns true when a file is safe and appropriate to edit as UTF-8 text in-app.
 */
export function isTextEditableFile(name: string, mimeType: string): boolean {
  const normalizedMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (normalizedMime.startsWith('text/') || TEXT_EDITABLE_MIME_TYPES.has(normalizedMime)) {
    return true;
  }

  const baseName = sanitizeFilename(name);
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === baseName.length - 1) {
    return false;
  }
  const ext = baseName.slice(dotIdx + 1).toLowerCase();
  return TEXT_EDITABLE_EXTENSIONS.has(ext);
}

/**
 * Normalizes a user-supplied filename by stripping path segments and unsafe characters.
 */
export function sanitizeFilename(name: string): string {
  const normalized = String(name ?? '')
    .replace(/\0/g, '')
    .replace(/\\/g, '/');

  const segments = normalized.split('/').filter((seg) => seg.length > 0);
  const lastSegment = segments.length > 0 ? segments[segments.length - 1] : '';

  const cleaned = lastSegment
    .replace(/[\x00-\x1f\x7f<>:"|?*]/g, '')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'untitled';
  }

  return cleaned;
}
