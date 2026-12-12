import crypto from 'node:crypto';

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
  'table',
  'child_page',
  'kanban',
  'reminder',
  'file',
  'file_folder',
  'columns',
  'database_view',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export const PROPERTY_TYPES = [
  'status',
  'priority',
  'select',
  'multi_select',
  'date',
  'person',
  'relation',
  'url',
  'number',
  'checkbox',
] as const;

export type PropertyType = (typeof PROPERTY_TYPES)[number];

export interface PropertyOption {
  id: string;
  label: string;
  color?: string;
}

export interface PropertyDefinition {
  id: string;
  name: string;
  type: PropertyType;
  options?: PropertyOption[];
  target_database_id?: string | null;
}

export interface DatabaseSchema {
  properties: PropertyDefinition[];
}

export const DATABASE_VIEW_TYPES = [
  'kanban',
  'table',
  'board',
  'gallery',
  'list',
  'chart',
  'dashboard',
  'timeline',
  'feed',
  'calendar',
] as const;

export type DatabaseViewType = (typeof DATABASE_VIEW_TYPES)[number];

export interface DatabaseFilter {
  property_id: string;
  operator:
    | 'equals'
    | 'not_equals'
    | 'contains'
    | 'is_empty'
    | 'is_not_empty'
    | 'before'
    | 'after';
  value?: unknown;
}

export interface DatabaseSort {
  property_id: string;
  direction: 'asc' | 'desc';
}

export interface DatabaseViewConfig {
  filters?: DatabaseFilter[];
  sorts?: DatabaseSort[];
  group_by?: string | null;
  visible_columns?: string[];
}

export interface DatabaseView {
  id: string;
  database_id: string;
  name: string;
  view_type: DatabaseViewType;
  config: DatabaseViewConfig;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ActivityLogEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  actor: string;
  action: string;
  diff: Record<string, unknown>;
  created_at: string;
}

export type PageFont = 'default' | 'serif' | 'mono';

export interface PageSettings {
  font?: PageFont;
  small_text?: boolean;
  full_width?: boolean;
  locked?: boolean;
}

export interface Page {
  id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  cover_url?: string | null;
  cover_position?: number | null;
  page_settings?: PageSettings;
  is_template: boolean;
  is_database?: boolean;
  database_schema?: DatabaseSchema;
  properties?: Record<string, unknown>;
  /** True while the page is in Trash (soft deleted). */
  archived: boolean;
  /** When the page was moved to Trash; shared by every page trashed in the same action. */
  deleted_at?: string | null;
  deleted_by?: string | null;
  position: number;
  /** Set while the page is a workspace favorite (shown in the sidebar Favorites section). */
  favorited_at?: string | null;
  favorited_by?: string | null;
  created_by: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

/** A top-level item shown in the Trash list (its sub-pages are restored with it). */
export interface TrashItem {
  id: string;
  title: string;
  icon: string | null;
  is_database: boolean;
  parent_id: string | null;
  /** Title of the page it was in before it was trashed, or null for a top-level page. */
  parent_title: string | null;
  deleted_at: string;
  deleted_by: string | null;
  /** Number of sub-pages that were trashed together with this item. */
  descendant_count: number;
}

/** Inline formatting of one rich-text span (Notion-style). `color` is "default", a palette name, or "<name>_background". */
export interface RichTextAnnotations {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  code: boolean;
  color: string;
}

export interface RichTextSpan {
  text: string;
  annotations: RichTextAnnotations;
  href?: string;
}

export interface Block {
  id: string;
  page_id: string;
  type: BlockType;
  position: number;
  content: Record<string, unknown>;
  /**
   * Optional formatted spans for the block's text (editor spike; column not applied yet).
   * `content.text` stays authoritative: spans are only used while their concatenated text equals it.
   */
  rich_text?: RichTextSpan[] | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FileFolderItem {
  file_id: string;
  category?: string;
  caption?: string;
}

export type FileFolderViewMode = 'grid' | 'list' | 'compact';

export interface FileFolderContent {
  title: string;
  description?: string;
  view: FileFolderViewMode;
  categories?: string[];
  items: FileFolderItem[];
}

export type ColumnItemType = 'text' | 'heading' | 'todo' | 'callout' | 'file';

export interface ColumnCellItem {
  id: string;
  type: ColumnItemType;
  text?: string;
  checked?: boolean;
  icon?: string;
  file_id?: string | null;
}

export interface ColumnPane {
  id: string;
  items: ColumnCellItem[];
}

export interface ColumnsContent {
  count: 1 | 2 | 3;
  widths?: number[];
  columns: ColumnPane[];
}

export const TASK_STATUSES = ['todo', 'in_progress', 'review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface WorkspaceTask {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_email: string | null;
  start_date: string | null;
  due_date: string | null;
  position: number;
  tags: string[];
  linked_page_id: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PageComment {
  id: string;
  page_id: string;
  block_id: string | null;
  author_email: string;
  body: string;
  resolved_at: string | null;
  created_at: string;
}

export interface BacklinkItem {
  page_id: string;
  page_title: string;
  page_icon: string | null;
  block_id: string;
  snippet: string;
}

export interface TableContent {
  rows: string[][];
  has_header?: boolean;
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

export interface OAuthClientRecord {
  id: string;
  client_id: string;
  name: string;
  redirect_uris: string[];
  grant_types: string[];
  scopes: string[];
  created_by: string | null;
  created_at: string;
}

export interface BulkPageInput {
  parent_id?: string | null;
  title: string;
  icon?: string | null;
  is_template?: boolean;
  is_database?: boolean;
  database_schema?: DatabaseSchema;
  properties?: Record<string, unknown>;
  position?: number;
  blocks?: Array<{
    type: BlockType;
    content?: Record<string, unknown>;
    position?: number;
  }>;
  children?: BulkPageInput[];
}

export interface AuthContext {
  kind: 'user' | 'api_key' | 'oauth';
  actor: string;
  keyId?: string;
  clientId?: string;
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
const PROPERTY_TYPE_SET: ReadonlySet<string> = new Set(PROPERTY_TYPES);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function createDefaultProjectDatabaseSchema(): DatabaseSchema {
  return {
    properties: [
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: [
          { id: 'todo', label: 'To Do', color: 'neutral' },
          { id: 'in_progress', label: 'In Progress', color: 'blue' },
          { id: 'review', label: 'Review', color: 'amber' },
          { id: 'done', label: 'Done', color: 'emerald' },
        ],
      },
      {
        id: 'priority',
        name: 'Priority',
        type: 'priority',
        options: [
          { id: 'low', label: 'Low', color: 'neutral' },
          { id: 'medium', label: 'Medium', color: 'amber' },
          { id: 'high', label: 'High', color: 'rose' },
        ],
      },
      { id: 'assignee', name: 'Assignee', type: 'person' },
      { id: 'due_date', name: 'Due Date', type: 'date' },
      {
        id: 'tags',
        name: 'Tags',
        type: 'multi_select',
        options: [],
      },
    ],
  };
}

export function validateDatabaseSchema(raw: unknown): DatabaseSchema {
  if (raw === undefined || raw === null) {
    return { properties: [] };
  }
  const obj = asPlainObject(raw, 'Database schema');
  const rawProps = obj.properties === undefined ? [] : obj.properties;
  if (!Array.isArray(rawProps)) {
    throw new HttpError(400, 'database_schema.properties must be an array', 'VALIDATION_ERROR');
  }

  const seenIds = new Set<string>();
  const properties: PropertyDefinition[] = rawProps.map((item) => {
    const p = asPlainObject(item, 'Property definition');
    const name = readOptionalString(p, 'name', '').trim();
    if (!name) {
      throw new HttpError(400, 'Property definition requires a non-empty name', 'VALIDATION_ERROR');
    }
    const id =
      readOptionalString(p, 'id', '').trim() ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') ||
      crypto.randomUUID();
    if (seenIds.has(id)) {
      throw new HttpError(400, `Duplicate property id "${id}"`, 'VALIDATION_ERROR');
    }
    seenIds.add(id);

    const type = readOptionalString(p, 'type', '');
    if (!PROPERTY_TYPE_SET.has(type)) {
      throw new HttpError(400, `Unknown property type: ${type}`, 'VALIDATION_ERROR');
    }

    const def: PropertyDefinition = {
      id,
      name,
      type: type as PropertyType,
    };

    if (p.options !== undefined && p.options !== null) {
      if (!Array.isArray(p.options)) {
        throw new HttpError(400, `Property "${id}" options must be an array`, 'VALIDATION_ERROR');
      }
      def.options = p.options.map((opt) => {
        const o = asPlainObject(opt, 'Property option');
        const label = readOptionalString(o, 'label', '').trim();
        if (!label) {
          throw new HttpError(400, `Property "${id}" option requires a label`, 'VALIDATION_ERROR');
        }
        const optId = readOptionalString(o, 'id', '').trim() || label.toLowerCase().replace(/\s+/g, '_');
        const color = o.color !== undefined && o.color !== null ? String(o.color) : undefined;
        return color ? { id: optId, label, color } : { id: optId, label };
      });
    }

    if (p.target_database_id !== undefined && p.target_database_id !== null) {
      if (typeof p.target_database_id !== 'string') {
        throw new HttpError(400, 'target_database_id must be a string or null', 'VALIDATION_ERROR');
      }
      const trimmed = p.target_database_id.trim();
      def.target_database_id = trimmed || null;
    }

    return def;
  });

  return { properties };
}

export function validatePageProperties(
  schema: DatabaseSchema,
  raw: unknown
): Record<string, unknown> {
  if (raw === undefined || raw === null) {
    return {};
  }
  const obj = asPlainObject(raw, 'Page properties');
  const defMap = new Map(schema.properties.map((p) => [p.id, p]));
  const normalized: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(obj)) {
    const def = defMap.get(key);
    if (!def) {
      if (defMap.size > 0) {
        throw new HttpError(400, `Unknown property "${key}"`, 'VALIDATION_ERROR');
      }
      normalized[key] = val;
      continue;
    }

    if (val === null || val === undefined || val === '') {
      normalized[key] = def.type === 'multi_select' || def.type === 'relation' ? [] : def.type === 'checkbox' ? false : null;
      continue;
    }

    switch (def.type) {
      case 'status':
      case 'priority':
      case 'select':
      case 'person': {
        if (typeof val !== 'string') {
          throw new HttpError(400, `Property "${key}" must be a string`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
      case 'multi_select': {
        if (!Array.isArray(val) || val.some((v) => typeof v !== 'string')) {
          throw new HttpError(400, `Property "${key}" must be an array of strings`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
      case 'relation': {
        if (!Array.isArray(val) || val.some((v) => typeof v !== 'string' || !UUID_RE.test(v))) {
          throw new HttpError(400, `Property "${key}" must be an array of valid page UUIDs`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
      case 'date': {
        if (typeof val !== 'string' || Number.isNaN(Date.parse(val))) {
          throw new HttpError(400, `Property "${key}" must be a valid date string`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
      case 'url': {
        if (typeof val !== 'string') {
          throw new HttpError(400, `Property "${key}" must be a URL string`, 'VALIDATION_ERROR');
        }
        try {
          new URL(val);
        } catch {
          throw new HttpError(400, `Property "${key}" must be a valid URL`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
      case 'number': {
        if (typeof val !== 'number' || Number.isNaN(val)) {
          throw new HttpError(400, `Property "${key}" must be a number`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
      case 'checkbox': {
        if (typeof val !== 'boolean') {
          throw new HttpError(400, `Property "${key}" must be a boolean`, 'VALIDATION_ERROR');
        }
        normalized[key] = val;
        break;
      }
    }
  }

  return normalized;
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
    case 'table': {
      const rawRows = Array.isArray(obj.rows) ? obj.rows : [['', ''], ['', '']];
      const rows = rawRows.map((row) =>
        Array.isArray(row) ? row.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))) : ['']
      );
      if (rows.length === 0) rows.push(['', '']);
      return {
        rows,
        has_header: obj.has_header !== undefined ? Boolean(obj.has_header) : true,
      };
    }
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
    case 'file_folder': {
      const title = readOptionalString(obj, 'title', 'File Folder').trim() || 'File Folder';
      const description = readOptionalString(obj, 'description', '').trim();
      const rawView = obj.view;
      const view: FileFolderViewMode =
        rawView === 'list' || rawView === 'compact' || rawView === 'grid' ? rawView : 'grid';
      const seenCats = new Set<string>();
      const categories: string[] = [];
      if (Array.isArray(obj.categories)) {
        for (const c of obj.categories) {
          if (typeof c !== 'string') continue;
          const trimmed = c.trim();
          if (!trimmed || seenCats.has(trimmed.toLowerCase())) continue;
          seenCats.add(trimmed.toLowerCase());
          categories.push(trimmed);
        }
      }
      const items: FileFolderItem[] = [];
      if (Array.isArray(obj.items)) {
        for (const rawItem of obj.items) {
          if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
          const rec = rawItem as Record<string, unknown>;
          const fileId = typeof rec.file_id === 'string' ? rec.file_id.trim() : '';
          if (!fileId) continue;
          const item: FileFolderItem = { file_id: fileId };
          if (typeof rec.category === 'string' && rec.category.trim()) {
            item.category = rec.category.trim();
          }
          if (typeof rec.caption === 'string' && rec.caption.trim()) {
            item.caption = rec.caption.trim();
          }
          items.push(item);
        }
      }
      return { title, description, view, categories, items };
    }
    case 'columns': {
      const rawCount = Number(obj.count);
      const count: 1 | 2 | 3 = rawCount === 1 ? 1 : rawCount === 3 ? 3 : 2;
      const rawColumns = Array.isArray(obj.columns) ? obj.columns : [];
      const columns: ColumnPane[] = [];
      const targetLen = Math.max(count, Math.min(rawColumns.length, 3));
      for (let i = 0; i < targetLen; i++) {
        const rawPane = rawColumns[i];
        const paneObj =
          rawPane && typeof rawPane === 'object' && !Array.isArray(rawPane)
            ? (rawPane as Record<string, unknown>)
            : {};
        const paneId =
          typeof paneObj.id === 'string' && paneObj.id.trim()
            ? paneObj.id.trim()
            : `col-${i + 1}`;
        const rawItems = Array.isArray(paneObj.items) ? paneObj.items : [];
        const items: ColumnCellItem[] = [];
        for (let j = 0; j < rawItems.length; j++) {
          const rawItem = rawItems[j];
          if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
          const itemObj = rawItem as Record<string, unknown>;
          const itemType: ColumnItemType =
            itemObj.type === 'heading' ||
            itemObj.type === 'todo' ||
            itemObj.type === 'callout' ||
            itemObj.type === 'file'
              ? itemObj.type
              : 'text';
          const itemId =
            typeof itemObj.id === 'string' && itemObj.id.trim()
              ? itemObj.id.trim()
              : `${paneId}-item-${j + 1}`;
          const item: ColumnCellItem = { id: itemId, type: itemType };
          if (itemType === 'file') {
            item.file_id =
              typeof itemObj.file_id === 'string' && itemObj.file_id.trim()
                ? itemObj.file_id.trim()
                : null;
          } else {
            item.text = typeof itemObj.text === 'string' ? itemObj.text : '';
            if (itemType === 'todo') item.checked = Boolean(itemObj.checked);
            if (itemType === 'callout') {
              item.icon =
                typeof itemObj.icon === 'string' && itemObj.icon.trim()
                  ? itemObj.icon.trim()
                  : '💡';
            }
          }
          items.push(item);
        }
        columns.push({ id: paneId, items });
      }
      const result: ColumnsContent = { count, columns };
      if (
        Array.isArray(obj.widths) &&
        obj.widths.length === count &&
        obj.widths.every((w) => typeof w === 'number' && Number.isFinite(w) && w >= 10)
      ) {
        result.widths = obj.widths;
      }
      return result as unknown as Record<string, unknown>;
    }
    case 'database_view': {
      const databaseId = readOptionalString(obj, 'database_id', '').trim();
      if (!databaseId) {
        throw new HttpError(
          400,
          'database_view block requires a non-empty database_id',
          'INVALID_BLOCK_CONTENT'
        );
      }
      const viewId =
        obj.view_id !== undefined && obj.view_id !== null
          ? readOptionalString(obj, 'view_id', '').trim() || null
          : null;
      return { database_id: databaseId, view_id: viewId };
    }
    case 'kanban':
      return validateKanbanContent(obj);
    case 'reminder':
      return validateReminderContent(obj);
  }
}

const TEXT_EDITABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  'txt', 'md', 'markdown', 'json', 'jsonc', 'csv', 'tsv', 'ts', 'tsx',
  'js', 'jsx', 'mjs', 'cjs', 'py', 'yml', 'yaml', 'sql', 'html', 'htm',
  'css', 'scss', 'xml', 'sh', 'bash', 'zsh', 'env', 'toml', 'ini', 'cfg',
  'conf', 'log', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'hpp', 'rb', 'php',
]);

const TEXT_EDITABLE_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/json', 'application/ld+json', 'application/xml',
  'application/javascript', 'application/typescript', 'application/x-yaml',
  'application/yaml', 'application/sql', 'application/x-sh', 'application/toml',
]);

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
