import type { SupabaseClient } from '@supabase/supabase-js';
import { getServiceClient } from './supabase';
import { extractMentionedEmails, extractTextFromBlockContent } from './mentions';
import {
  PLAIN_ANNOTATIONS,
  RICH_TEXT_TYPES,
  getBlockText,
  normalizeRichText,
} from './editor/blockDoc';
import {
  DATABASE_VIEW_TYPES,
  HttpError,
  createDefaultProjectDatabaseSchema,
  validateBlockContent,
  validateDatabaseSchema,
  validatePageProperties,
  type ActivityLogEntry,
  type BacklinkItem,
  type Block,
  type BlockType,
  type BulkPageInput,
  type DatabaseFilter,
  type DatabaseSchema,
  type DatabaseSort,
  type DatabaseView,
  type DatabaseViewConfig,
  type DatabaseViewType,
  type FileRecord,
  type Page,
  type PageSettings,
  type ReminderContent,
  type RichTextSpan,
  type TrashItem,
} from './types';

export interface WorkspaceQueryError {
  message: string;
  code?: string;
}

export interface WorkspaceQueryResult<T = unknown> {
  data: T;
  error: WorkspaceQueryError | null;
}

export interface WorkspaceFilterBuilder<T = unknown>
  extends PromiseLike<WorkspaceQueryResult<T>> {
  select(columns?: string): WorkspaceFilterBuilder<T>;
  eq(column: string, value: unknown): WorkspaceFilterBuilder<T>;
  in(column: string, values: unknown[]): WorkspaceFilterBuilder<T>;
  order(column: string, options?: { ascending?: boolean }): WorkspaceFilterBuilder<T>;
  single(): PromiseLike<WorkspaceQueryResult<T>>;
  maybeSingle(): PromiseLike<WorkspaceQueryResult<T | null>>;
}

export interface WorkspaceTableClient {
  select(columns?: string): WorkspaceFilterBuilder;
  insert(
    values: Record<string, unknown> | Array<Record<string, unknown>>
  ): WorkspaceFilterBuilder;
  update(values: Record<string, unknown>): WorkspaceFilterBuilder;
  delete(): WorkspaceFilterBuilder;
}

export interface WorkspaceDb {
  from(table: string): WorkspaceTableClient;
}

export type WorkspaceClient = SupabaseClient | WorkspaceDb;

export function resolveDb(db?: WorkspaceClient): WorkspaceDb {
  const client = db ?? getServiceClient();
  return client as unknown as WorkspaceDb;
}

export function assertNoDbError(error: WorkspaceQueryError | null, context: string): void {
  if (error) {
    throw new HttpError(500, `${context}: ${error.message}`, 'DB_ERROR');
  }
}

async function requirePageExists(
  client: WorkspaceDb,
  pageId: string,
  message = 'Page not found'
): Promise<Page> {
  const { data, error } = await client
    .from('pages')
    .select('*')
    .eq('id', pageId)
    .maybeSingle();

  assertNoDbError(error, 'Failed to fetch page');
  if (!data) {
    throw new HttpError(404, message, 'NOT_FOUND');
  }
  return data as Page;
}

/** Days a page stays in Trash before it is permanently deleted. */
export const TRASH_RETENTION_DAYS = 30;

type PageAccess = 'read' | 'write';

/**
 * Loads a page that is not in Trash. Reading a trashed page is a 404 (it is gone from the
 * workspace), writing to one is a 409 (it still exists and can be restored).
 */
async function requireLivePage(
  client: WorkspaceDb,
  pageId: string,
  access: PageAccess,
  message = 'Page not found'
): Promise<Page> {
  const page = await requirePageExists(client, pageId, message);
  assertPageNotTrashed(page, access);
  return page;
}

function assertPageNotTrashed(page: Pick<Page, 'archived'>, access: PageAccess): void {
  if (!page.archived) return;
  if (access === 'read') {
    throw new HttpError(
      404,
      'Page is in Trash. Restore it to access it.',
      'PAGE_IN_TRASH'
    );
  }
  throw new HttpError(
    409,
    'Page is in Trash and cannot be modified. Restore it first.',
    'PAGE_IN_TRASH'
  );
}

function sameTrashBatch(
  a: { deleted_at?: string | null },
  b: { deleted_at?: string | null }
): boolean {
  const ta = a.deleted_at ? Date.parse(a.deleted_at) : null;
  const tb = b.deleted_at ? Date.parse(b.deleted_at) : null;
  return ta === tb;
}

interface PageTreeRow {
  id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  is_database?: boolean;
  archived: boolean;
  deleted_at?: string | null;
  deleted_by?: string | null;
  updated_at?: string;
}

const PAGE_TREE_COLUMNS =
  'id, parent_id, title, icon, is_database, archived, deleted_at, deleted_by, updated_at';

async function loadPageTree(client: WorkspaceDb): Promise<PageTreeRow[]> {
  const { data, error } = await client.from('pages').select(PAGE_TREE_COLUMNS);
  assertNoDbError(error, 'Failed to load page tree');
  return (data ?? []) as PageTreeRow[];
}

function childrenIndex(rows: PageTreeRow[]): Map<string, PageTreeRow[]> {
  const index = new Map<string, PageTreeRow[]>();
  for (const row of rows) {
    if (row.parent_id === null || row.parent_id === undefined) continue;
    const list = index.get(row.parent_id);
    if (list) list.push(row);
    else index.set(row.parent_id, [row]);
  }
  return index;
}

/** Collects every descendant of `rootId` (excluding the root) accepted by `include`. */
function collectDescendants(
  rootId: string,
  index: Map<string, PageTreeRow[]>,
  include: (row: PageTreeRow) => boolean
): PageTreeRow[] {
  const out: PageTreeRow[] = [];
  const seen = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const child of index.get(current) ?? []) {
      if (seen.has(child.id) || !include(child)) continue;
      seen.add(child.id);
      out.push(child);
      stack.push(child.id);
    }
  }
  return out;
}

function normalizeTitle(title: unknown, fallback = 'Untitled'): string {
  if (title === undefined || title === null) {
    return fallback;
  }
  if (typeof title !== 'string') {
    throw new HttpError(400, 'Page title must be a string', 'VALIDATION_ERROR');
  }
  return title.trim() || fallback;
}

async function getNextPagePosition(client: WorkspaceDb, parentId: string | null): Promise<number> {
  const { data, error } = await client.from('pages').select('parent_id, position');
  assertNoDbError(error, 'Failed to compute page position');

  const rows = (data ?? []) as Array<{ parent_id: string | null; position: number }>;
  let maxPos = -1;
  for (const row of rows) {
    if ((row.parent_id ?? null) === parentId && typeof row.position === 'number') {
      if (row.position > maxPos) {
        maxPos = row.position;
      }
    }
  }
  return maxPos + 1;
}

async function getNextBlockPosition(client: WorkspaceDb, pageId: string): Promise<number> {
  const { data, error } = await client
    .from('blocks')
    .select('position')
    .eq('page_id', pageId);

  assertNoDbError(error, 'Failed to compute block position');
  const rows = (data ?? []) as Array<{ position: number }>;
  let maxPos = -1;
  for (const row of rows) {
    if (typeof row.position === 'number' && row.position > maxPos) {
      maxPos = row.position;
    }
  }
  return maxPos + 1;
}

export async function listPages(
  opts: { includeArchived?: boolean; onlyTemplates?: boolean } = {},
  db?: WorkspaceClient
): Promise<Page[]> {
  const client = resolveDb(db);
  let query = client.from('pages').select('*');

  if (!opts.includeArchived) {
    query = query.eq('archived', false);
  }
  if (opts.onlyTemplates) {
    query = query.eq('is_template', true);
  }

  const { data, error } = await query.order('position', { ascending: true });
  assertNoDbError(error, 'Failed to list pages');
  return (data ?? []) as Page[];
}

export async function getPageWithBlocks(
  pageId: string,
  db?: WorkspaceClient,
  opts: { includeTrashed?: boolean } = {}
): Promise<{ page: Page; blocks: Block[]; files: FileRecord[] }> {
  const client = resolveDb(db);
  const page = await requirePageExists(client, pageId);
  // Trashed pages are hidden unless the caller (the web UI's read-only Trash view) opts in.
  if (!opts.includeTrashed) {
    assertPageNotTrashed(page, 'read');
  }

  const [blocksRes, filesRes] = await Promise.all([
    client
      .from('blocks')
      .select('*')
      .eq('page_id', pageId)
      .order('position', { ascending: true }),
    client
      .from('files')
      .select('*')
      .eq('page_id', pageId)
      .order('created_at', { ascending: true }),
  ]);

  assertNoDbError(blocksRes.error, 'Failed to load page blocks');
  assertNoDbError(filesRes.error, 'Failed to load page files');

  const blocks = ((blocksRes.data ?? []) as Block[]).map(serializeBlock);
  const files = (filesRes.data ?? []) as FileRecord[];
  const existingFileIds = new Set(files.map((f) => f.id));
  const missingFileIds = Array.from(
    new Set(
      blocks
        .flatMap((b) => {
          if (b.type === 'file' && typeof b.content?.file_id === 'string') {
            return [String(b.content.file_id)];
          }
          if (b.type === 'file_folder' && Array.isArray(b.content?.items)) {
            return (b.content.items as Array<{ file_id?: unknown }>)
              .map((item) => (typeof item?.file_id === 'string' ? item.file_id : ''))
              .filter(Boolean);
          }
          if (b.type === 'columns' && Array.isArray(b.content?.columns)) {
            return (b.content.columns as Array<{ items?: Array<{ file_id?: unknown }> }>).flatMap(
              (col) =>
                Array.isArray(col?.items)
                  ? col.items
                      .map((it) => (typeof it?.file_id === 'string' ? it.file_id : ''))
                      .filter(Boolean)
                  : []
            );
          }
          return [];
        })
        .filter((id) => id.length > 0 && !existingFileIds.has(id))
    )
  );

  if (missingFileIds.length > 0) {
    const { data: extraFiles, error: extraError } = await client
      .from('files')
      .select('*')
      .in('id', missingFileIds);
    if (!extraError && Array.isArray(extraFiles)) {
      files.push(...(extraFiles as FileRecord[]));
    }
  }

  return {
    page,
    blocks,
    files,
  };
}

export async function createPage(
  input: {
    title?: string;
    parent_id?: string | null;
    icon?: string | null;
    is_template?: boolean;
    is_database?: boolean;
    database_schema?: DatabaseSchema;
    properties?: Record<string, unknown>;
    position?: number;
    actor: string;
  },
  db?: WorkspaceClient
): Promise<Page> {
  const client = resolveDb(db);
  const parentId = input.parent_id ?? null;

  if (parentId !== null) {
    // Nesting is unlimited: any live page (at any depth) can be a parent.
    await requireLivePage(client, parentId, 'write', 'Parent page not found');
  }

  const position =
    typeof input.position === 'number' && Number.isFinite(input.position)
      ? input.position
      : await getNextPagePosition(client, parentId);

  const insertPayload: Record<string, unknown> = {
    parent_id: parentId,
    title: normalizeTitle(input.title, 'Untitled'),
    icon: input.icon ?? null,
    is_template: Boolean(input.is_template),
    archived: false,
    position,
    created_by: input.actor,
  };
  if (input.is_database !== undefined) {
    insertPayload.is_database = Boolean(input.is_database);
  }
  if (input.database_schema !== undefined) {
    insertPayload.database_schema = validateDatabaseSchema(input.database_schema);
  }
  if (input.properties !== undefined) {
    insertPayload.properties = input.properties;
  }

  const { data, error } = await client
    .from('pages')
    .insert(insertPayload)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to create page');
  return data as Page;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAutoChildPageBlock(type: BlockType, content: unknown): boolean {
  if (type !== 'child_page') {
    return false;
  }
  if (content === undefined || content === null) {
    return true;
  }
  if (!isPlainObject(content)) {
    throw new HttpError(400, 'Block content must be an object', 'INVALID_BLOCK_CONTENT');
  }
  if (
    content.child_page_id !== undefined &&
    content.child_page_id !== null &&
    typeof content.child_page_id !== 'string'
  ) {
    throw new HttpError(400, 'Field "child_page_id" must be a string', 'INVALID_BLOCK_CONTENT');
  }
  const childId = typeof content.child_page_id === 'string' ? content.child_page_id.trim() : '';
  return childId === '';
}

function validateBulkTree(items: unknown): void {
  if (!Array.isArray(items) || items.length === 0) {
    throw new HttpError(400, 'Bulk pages payload must be a non-empty array', 'VALIDATION_ERROR');
  }

  const visit = (node: unknown, path: string): void => {
    if (!isPlainObject(node)) {
      throw new HttpError(400, `${path} must be an object`, 'VALIDATION_ERROR');
    }
    if (typeof node.title !== 'string' || node.title.trim().length === 0) {
      throw new HttpError(400, `${path}.title must be a non-empty string`, 'VALIDATION_ERROR');
    }
    if (node.blocks !== undefined) {
      if (!Array.isArray(node.blocks)) {
        throw new HttpError(400, `${path}.blocks must be an array`, 'VALIDATION_ERROR');
      }
      for (let i = 0; i < node.blocks.length; i++) {
        const blk = node.blocks[i];
        if (!isPlainObject(blk)) {
          throw new HttpError(400, `${path}.blocks[${i}] must be an object`, 'VALIDATION_ERROR');
        }
        const blkType = blk.type as BlockType;
        if (!isAutoChildPageBlock(blkType, blk.content)) {
          validateBlockContent(blkType, blk.content);
        }
      }
    }
    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) {
        throw new HttpError(400, `${path}.children must be an array`, 'VALIDATION_ERROR');
      }
      for (let i = 0; i < node.children.length; i++) {
        visit(node.children[i], `${path}.children[${i}]`);
      }
    }
  };

  for (let i = 0; i < items.length; i++) {
    visit(items[i], `pages[${i}]`);
  }
}

export async function createPagesBulk(
  items: BulkPageInput[],
  actor: string,
  db?: WorkspaceClient
): Promise<{ pages: Page[]; blocksCreated: number }> {
  validateBulkTree(items);
  const client = resolveDb(db);

  for (const item of items) {
    if (item.parent_id !== undefined && item.parent_id !== null) {
      await requireLivePage(client, item.parent_id, 'write', 'Parent page not found');
    }
  }

  const createdPages: Page[] = [];
  let blocksCreated = 0;

  const insertNode = async (
    node: BulkPageInput,
    parentId: string | null,
    defaultPos: number
  ): Promise<void> => {
    const page = await createPage(
      {
        title: node.title.trim(),
        parent_id: parentId,
        icon: node.icon ?? null,
        is_template: Boolean(node.is_template),
        position: node.position ?? defaultPos,
        actor,
      },
      client
    );
    createdPages.push(page);

    if (node.blocks && node.blocks.length > 0) {
      const inserted = await addBlocks(page.id, node.blocks, actor, client);
      blocksCreated += inserted.length;
    }

    if (node.children && node.children.length > 0) {
      for (let i = 0; i < node.children.length; i++) {
        await insertNode(node.children[i], page.id, i);
      }
    }
  };

  for (let i = 0; i < items.length; i++) {
    await insertNode(items[i], items[i].parent_id ?? null, i);
  }

  return { pages: createdPages, blocksCreated };
}

export async function updatePage(
  pageId: string,
  patch: {
    title?: string;
    icon?: string | null;
    cover_url?: string | null;
    cover_position?: number;
    page_settings?: PageSettings;
    parent_id?: string | null;
    is_template?: boolean;
    is_database?: boolean;
    database_schema?: DatabaseSchema;
    properties?: Record<string, unknown>;
    archived?: boolean;
    position?: number;
    actor?: string;
  },
  db?: WorkspaceClient
): Promise<Page> {
  const client = resolveDb(db);
  let existing = await requirePageExists(client, pageId);

  if (existing.archived) {
    // The only write allowed on a trashed page is taking it out of Trash.
    if (patch.archived !== false) {
      assertPageNotTrashed(existing, 'write');
    }
    existing = await restorePage(pageId, client, patch.actor);
  }

  if (patch.parent_id !== undefined && patch.parent_id !== null) {
    if (patch.parent_id === pageId) {
      throw new HttpError(400, 'A page cannot be moved under itself', 'CYCLIC_HIERARCHY');
    }

    const { data, error } = await client.from('pages').select('id, parent_id, archived');
    assertNoDbError(error, 'Failed to check page hierarchy');

    const rows = (data ?? []) as Array<{
      id: string;
      parent_id: string | null;
      archived?: boolean;
    }>;
    const parentMap = new Map<string, string | null>();
    const rowById = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      parentMap.set(row.id, row.parent_id ?? null);
      rowById.set(row.id, row);
    }

    const targetParent = rowById.get(patch.parent_id);
    if (!targetParent) {
      throw new HttpError(404, 'Parent page not found', 'NOT_FOUND');
    }
    if (targetParent.archived) {
      throw new HttpError(
        409,
        'Target parent page is in Trash. Restore it first.',
        'PAGE_IN_TRASH'
      );
    }

    // Cycle prevention: walking up from the new parent must never reach the page being moved,
    // otherwise the target is one of the page's own descendants.
    const visited = new Set<string>();
    let currentId: string | null = patch.parent_id;
    while (currentId !== null) {
      if (currentId === pageId) {
        throw new HttpError(
          400,
          'A page cannot be moved under one of its own sub-pages',
          'CYCLIC_HIERARCHY'
        );
      }
      if (visited.has(currentId)) {
        break;
      }
      visited.add(currentId);
      currentId = parentMap.get(currentId) ?? null;
    }
  }

  const updates: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    updates.title = normalizeTitle(patch.title, 'Untitled');
  }
  if (patch.icon !== undefined) {
    updates.icon = patch.icon;
  }
  if (patch.cover_url !== undefined) {
    updates.cover_url = patch.cover_url;
  }
  if (patch.cover_position !== undefined) {
    if (typeof patch.cover_position !== 'number' || !Number.isFinite(patch.cover_position)) {
      throw new HttpError(400, 'cover_position must be a finite number', 'VALIDATION_ERROR');
    }
    updates.cover_position = Math.max(0, Math.min(100, Math.round(patch.cover_position)));
  }
  if (patch.page_settings !== undefined) {
    if (!isPlainObject(patch.page_settings)) {
      throw new HttpError(400, 'page_settings must be an object', 'VALIDATION_ERROR');
    }
    const merged: Record<string, unknown> = { ...(existing.page_settings ?? {}) };
    if (patch.page_settings.font !== undefined) {
      if (!['default', 'serif', 'mono'].includes(String(patch.page_settings.font))) {
        throw new HttpError(400, 'page_settings.font must be default, serif, or mono', 'VALIDATION_ERROR');
      }
      merged.font = patch.page_settings.font;
    }
    if (patch.page_settings.small_text !== undefined) {
      merged.small_text = Boolean(patch.page_settings.small_text);
    }
    if (patch.page_settings.full_width !== undefined) {
      merged.full_width = Boolean(patch.page_settings.full_width);
    }
    if (patch.page_settings.locked !== undefined) {
      merged.locked = Boolean(patch.page_settings.locked);
    }
    updates.page_settings = merged;
  }
  if (patch.parent_id !== undefined) {
    updates.parent_id = patch.parent_id;
  }
  if (patch.is_template !== undefined) {
    updates.is_template = patch.is_template;
  }
  if (patch.position !== undefined) {
    if (typeof patch.position !== 'number' || !Number.isFinite(patch.position)) {
      throw new HttpError(400, 'position must be a finite number', 'VALIDATION_ERROR');
    }
    updates.position = patch.position;
  }
  if (patch.is_database !== undefined) {
    updates.is_database = Boolean(patch.is_database);
  }
  if (patch.database_schema !== undefined) {
    updates.database_schema = validateDatabaseSchema(patch.database_schema);
  }
  if (patch.properties !== undefined) {
    updates.properties = patch.properties;
  }
  if (patch.actor !== undefined) {
    updates.updated_by = patch.actor;
  }

  let result = existing;
  if (Object.keys(updates).length > 0) {
    const { data, error } = await client
      .from('pages')
      .update(updates)
      .eq('id', pageId)
      .select('*')
      .single();

    assertNoDbError(error, 'Failed to update page');
    result = data as Page;
  }

  // `archived: true` is the same as deleting: the page and its sub-pages move to Trash.
  if (patch.archived === true) {
    await deletePage(pageId, client, patch.actor);
    return requirePageExists(client, pageId);
  }

  return result;
}

/**
 * Moves a page under another page (any depth) or back to the top level.
 *
 * Cycles are rejected with a 400 `CYCLIC_HIERARCHY` (a page cannot be moved under itself or one
 * of its own descendants). When `position` is omitted the page is appended after the new
 * parent's existing children so it never lands in the middle of the list unexpectedly.
 */
export async function movePage(
  pageId: string,
  input: { parent_id: string | null; position?: number; actor?: string },
  db?: WorkspaceClient
): Promise<Page> {
  const client = resolveDb(db);
  const existing = await requireLivePage(client, pageId, 'write');
  const parentId = input.parent_id ?? null;

  let position = input.position;
  if (position === undefined && (existing.parent_id ?? null) !== parentId) {
    position = await getNextPagePosition(client, parentId);
  }

  const moved = await updatePage(
    pageId,
    { parent_id: parentId, position, actor: input.actor },
    client
  );

  if ((existing.parent_id ?? null) !== parentId) {
    await logActivity(
      {
        entity_type: 'page',
        entity_id: pageId,
        actor: input.actor ?? 'system',
        action: 'move_page',
        diff: { title: existing.title, from_parent_id: existing.parent_id ?? null, to_parent_id: parentId },
      },
      client
    );
  }
  return moved;
}

/**
 * Stars or un-stars a page. Favorites are shared by everyone in the workspace (there is one
 * workspace and API/MCP callers are not tied to a person), stored as `pages.favorited_at`.
 * Idempotent: favoriting an already-favorite page keeps its original `favorited_at`, so the
 * Favorites section order stays stable. Does not count as an edit (`updated_at` is untouched).
 */
export async function setPageFavorite(
  pageId: string,
  favorite: boolean,
  actor?: string,
  db?: WorkspaceClient,
  now: Date = new Date()
): Promise<Page> {
  const client = resolveDb(db);
  const page = await requireLivePage(client, pageId, 'write');
  const already = Boolean(page.favorited_at);
  if (already === favorite) return page;

  const { data, error } = await client
    .from('pages')
    .update(
      favorite
        ? { favorited_at: now.toISOString(), favorited_by: actor ?? null }
        : { favorited_at: null, favorited_by: null }
    )
    .eq('id', pageId)
    .select('*')
    .single();
  assertNoDbError(error, 'Failed to update favorite');

  await logActivity(
    {
      entity_type: 'page',
      entity_id: pageId,
      actor: actor ?? 'system',
      action: favorite ? 'favorite_page' : 'unfavorite_page',
      diff: { title: page.title },
    },
    client
  );
  return data as Page;
}

/** Favorite pages (not in Trash), oldest favorite first. */
export async function listFavoritePages(db?: WorkspaceClient): Promise<Page[]> {
  const client = resolveDb(db);
  const { data, error } = await client.from('pages').select('*').eq('archived', false);
  assertNoDbError(error, 'Failed to list favorites');
  return ((data ?? []) as Page[])
    .filter((p) => Boolean(p.favorited_at))
    .sort((a, b) => Date.parse(a.favorited_at as string) - Date.parse(b.favorited_at as string));
}

export interface TrashResult {
  /** The page the caller trashed. */
  id: string;
  /** Number of pages moved to Trash (the page plus its sub-pages). */
  trashed_count: number;
  /** Shared by the whole subtree so it restores together. */
  deleted_at: string;
}

/**
 * Moves a page and all of its sub-pages to Trash (soft delete). The whole subtree gets the same
 * `deleted_at`, so restoring the page brings the same set back. Sub-pages that were already
 * in Trash from an earlier action keep their own timestamp.
 */
export async function deletePage(
  pageId: string,
  db?: WorkspaceClient,
  actor?: string,
  now: Date = new Date()
): Promise<TrashResult> {
  const client = resolveDb(db);
  const page = await requireLivePage(client, pageId, 'write');

  const rows = await loadPageTree(client);
  const descendants = collectDescendants(pageId, childrenIndex(rows), (row) => !row.archived);
  const ids = [pageId, ...descendants.map((row) => row.id)];
  const deletedAt = now.toISOString();
  const deletedBy = actor ?? null;

  const { error } = await client
    .from('pages')
    .update({ archived: true, deleted_at: deletedAt, deleted_by: deletedBy })
    .in('id', ids);
  assertNoDbError(error, 'Failed to move page to Trash');

  await logActivity(
    {
      entity_type: 'page',
      entity_id: pageId,
      actor: actor ?? 'system',
      action: 'trash_page',
      diff: { title: page.title, deleted_at: deletedAt, trashed_count: ids.length },
    },
    client
  );

  return { id: pageId, trashed_count: ids.length, deleted_at: deletedAt };
}

/**
 * Permanently deletes a page. Sub-pages, blocks and database views go with it through the
 * `on delete cascade` foreign keys; `files.page_id`/`block_id` are `on delete set null`, so
 * file rows and their storage objects are left in place exactly as the old hard delete did.
 * Only pages that are in Trash can be purged unless `force` is set.
 */
export async function purgePage(
  pageId: string,
  db?: WorkspaceClient,
  actor?: string,
  opts: { force?: boolean } = {}
): Promise<{ id: string; purged_count: number }> {
  const client = resolveDb(db);
  const page = await requirePageExists(client, pageId);
  if (!page.archived && !opts.force) {
    throw new HttpError(
      409,
      'Page is not in Trash. Move it to Trash before deleting it permanently.',
      'NOT_IN_TRASH'
    );
  }

  const rows = await loadPageTree(client);
  const descendants = collectDescendants(pageId, childrenIndex(rows), () => true);

  const { error } = await client.from('pages').delete().eq('id', pageId);
  assertNoDbError(error, 'Failed to delete page');

  await logActivity(
    {
      entity_type: 'page',
      entity_id: pageId,
      actor: actor ?? 'system',
      action: 'purge_page',
      diff: { title: page.title, purged_count: descendants.length + 1 },
    },
    client
  );

  return { id: pageId, purged_count: descendants.length + 1 };
}

/**
 * Restores a trashed page together with the sub-pages trashed in the same action. If its
 * parent is still in Trash (or no longer exists) the page comes back at the top level.
 */
export async function restorePage(
  pageId: string,
  db?: WorkspaceClient,
  actor?: string
): Promise<Page> {
  const client = resolveDb(db);
  const page = await requirePageExists(client, pageId);
  if (!page.archived) {
    throw new HttpError(409, 'Page is not in Trash', 'NOT_IN_TRASH');
  }

  const rows = await loadPageTree(client);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const batch = collectDescendants(
    pageId,
    childrenIndex(rows),
    (row) => row.archived && sameTrashBatch(row, page)
  );

  const parent = page.parent_id ? byId.get(page.parent_id) : undefined;
  const parentIsLive = parent !== undefined && !parent.archived;
  const reparent = page.parent_id !== null && !parentIsLive;

  const rootPatch: Record<string, unknown> = {
    archived: false,
    deleted_at: null,
    deleted_by: null,
  };
  if (reparent) {
    rootPatch.parent_id = null;
    rootPatch.position = await getNextPagePosition(client, null);
  }
  if (actor !== undefined) {
    rootPatch.updated_by = actor;
  }

  const { data, error } = await client
    .from('pages')
    .update(rootPatch)
    .eq('id', pageId)
    .select('*')
    .single();
  assertNoDbError(error, 'Failed to restore page');

  if (batch.length > 0) {
    const { error: childError } = await client
      .from('pages')
      .update({ archived: false, deleted_at: null, deleted_by: null })
      .in(
        'id',
        batch.map((row) => row.id)
      );
    assertNoDbError(childError, 'Failed to restore sub-pages');
  }

  await logActivity(
    {
      entity_type: 'page',
      entity_id: pageId,
      actor: actor ?? 'system',
      action: 'restore_page',
      diff: {
        title: page.title,
        restored_count: batch.length + 1,
        moved_to_top_level: reparent,
      },
    },
    client
  );

  return data as Page;
}

/**
 * Lists top-level items in Trash (a page whose parent was trashed in the same action is
 * shown inside that parent, not on its own), newest first. Items older than the retention
 * period are purged first.
 */
export async function listTrash(
  opts: { query?: string } = {},
  db?: WorkspaceClient,
  now: Date = new Date()
): Promise<TrashItem[]> {
  const client = resolveDb(db);

  try {
    await purgeExpiredTrash(TRASH_RETENTION_DAYS, client, now);
  } catch {
    // Listing must not fail because the opportunistic cleanup did.
  }

  const rows = await loadPageTree(client);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const index = childrenIndex(rows);
  const needle = typeof opts.query === 'string' ? opts.query.trim().toLowerCase() : '';

  const items: TrashItem[] = [];
  for (const row of rows) {
    if (!row.archived) continue;
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    if (parent && parent.archived && sameTrashBatch(parent, row)) continue;
    if (needle && !(row.title ?? '').toLowerCase().includes(needle)) continue;

    const batch = collectDescendants(row.id, index, (c) => c.archived && sameTrashBatch(c, row));
    items.push({
      id: row.id,
      title: row.title,
      icon: row.icon ?? null,
      is_database: Boolean(row.is_database),
      parent_id: row.parent_id ?? null,
      parent_title: parent ? parent.title : null,
      deleted_at: row.deleted_at ?? row.updated_at ?? new Date(0).toISOString(),
      deleted_by: row.deleted_by ?? null,
      descendant_count: batch.length,
    });
  }

  items.sort((a, b) => Date.parse(b.deleted_at) - Date.parse(a.deleted_at));
  return items;
}

/**
 * Permanently deletes top-level Trash items that were trashed more than `days` ago.
 * Pages archived before Trash existed (no `deleted_at`) are never purged automatically.
 */
export async function purgeExpiredTrash(
  days: number = TRASH_RETENTION_DAYS,
  db?: WorkspaceClient,
  now: Date = new Date()
): Promise<number> {
  const client = resolveDb(db);
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  const rows = await loadPageTree(client);
  const byId = new Map(rows.map((row) => [row.id, row]));

  let purged = 0;
  for (const row of rows) {
    if (!row.archived || !row.deleted_at) continue;
    if (Date.parse(row.deleted_at) >= cutoff) continue;
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    if (parent && parent.archived && sameTrashBatch(parent, row)) continue;
    await purgePage(row.id, client, 'system', { force: true });
    purged += 1;
  }
  return purged;
}

export async function listBlocks(pageId: string, db?: WorkspaceClient): Promise<Block[]> {
  const client = resolveDb(db);
  await requireLivePage(client, pageId, 'read');

  const { data, error } = await client
    .from('blocks')
    .select('*')
    .eq('page_id', pageId)
    .order('position', { ascending: true });

  assertNoDbError(error, 'Failed to list blocks');
  return ((data ?? []) as Block[]).map(serializeBlock);
}

function validateRichTextInput(
  raw: unknown,
  blockType: BlockType,
  content: Record<string, unknown>
): RichTextSpan[] | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'rich_text must be an array or null', 'VALIDATION_ERROR');
  }
  const sanitized: RichTextSpan[] = raw.map((item) => {
    if (!isPlainObject(item) || typeof item.text !== 'string') {
      throw new HttpError(400, 'Each rich_text span must be an object with a string text', 'VALIDATION_ERROR');
    }
    const ann = isPlainObject(item.annotations) ? item.annotations : {};
    const span: RichTextSpan = {
      text: item.text,
      annotations: {
        bold: Boolean(ann.bold ?? PLAIN_ANNOTATIONS.bold),
        italic: Boolean(ann.italic ?? PLAIN_ANNOTATIONS.italic),
        underline: Boolean(ann.underline ?? PLAIN_ANNOTATIONS.underline),
        strikethrough: Boolean(ann.strikethrough ?? PLAIN_ANNOTATIONS.strikethrough),
        code: Boolean(ann.code ?? PLAIN_ANNOTATIONS.code),
        color: typeof ann.color === 'string' && ann.color ? ann.color : PLAIN_ANNOTATIONS.color,
      },
    };
    if (typeof item.href === 'string' && item.href) {
      span.href = item.href;
    }
    return span;
  });
  if (!RICH_TEXT_TYPES.has(blockType)) {
    return null;
  }
  return normalizeRichText(getBlockText({ type: blockType, content }), sanitized);
}

function serializeBlock(block: Block): Block {
  const { rich_text, ...rest } = block;
  if (rich_text == null) {
    return rest;
  }
  const normalized = RICH_TEXT_TYPES.has(block.type)
    ? normalizeRichText(getBlockText(block), rich_text)
    : null;
  if (!normalized) {
    return rest;
  }
  return { ...rest, rich_text: normalized };
}

export async function addBlocks(
  pageId: string,
  blocks: Array<{
    id?: string;
    type: BlockType;
    content?: unknown;
    rich_text?: RichTextSpan[] | null;
    position?: number;
  }>,
  actor: string,
  db?: WorkspaceClient
): Promise<Block[]> {
  if (!Array.isArray(blocks)) {
    throw new HttpError(400, 'blocks must be an array', 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
  await requireLivePage(client, pageId, 'write');

  if (blocks.length === 0) {
    return [];
  }

  const prevalidated = blocks.map((blk) => {
    if (!isPlainObject(blk)) {
      throw new HttpError(400, 'Each block must be an object', 'VALIDATION_ERROR');
    }
    if (blk.id !== undefined && (typeof blk.id !== 'string' || !blk.id.trim())) {
      throw new HttpError(400, 'Block id must be a non-empty string', 'VALIDATION_ERROR');
    }
    if (blk.position !== undefined && (typeof blk.position !== 'number' || !Number.isFinite(blk.position))) {
      throw new HttpError(400, 'Block position must be a finite number', 'VALIDATION_ERROR');
    }
    const autoChild = isAutoChildPageBlock(blk.type, blk.content);
    const validatedContent = autoChild ? null : validateBlockContent(blk.type, blk.content);
    const richText =
      autoChild || validatedContent === null
        ? null
        : validateRichTextInput(blk.rich_text, blk.type, validatedContent);
    return { blk, autoChild, validatedContent, richText };
  });

  const needsNextPos = prevalidated.some(
    (item) => typeof item.blk.position !== 'number' || !Number.isFinite(item.blk.position)
  );
  let nextPos = needsNextPos ? await getNextBlockPosition(client, pageId) : 0;

  const rowsToInsert: Array<Record<string, unknown>> = [];
  for (const item of prevalidated) {
    let content = item.validatedContent;
    if (item.autoChild) {
      const rawObj = isPlainObject(item.blk.content) ? item.blk.content : {};
      const childTitle =
        typeof rawObj.title === 'string' && rawObj.title.trim() ? rawObj.title.trim() : 'Untitled';
      const childPage = await createPage(
        {
          title: childTitle,
          parent_id: pageId,
          actor,
        },
        client
      );
      content = validateBlockContent('child_page', { child_page_id: childPage.id });
    }

    const position =
      typeof item.blk.position === 'number' && Number.isFinite(item.blk.position)
        ? item.blk.position
        : nextPos++;

    const row: Record<string, unknown> = {
      page_id: pageId,
      type: item.blk.type,
      position,
      content,
    };
    if (item.blk.id) {
      row.id = item.blk.id.trim();
    }
    if (item.richText !== null) {
      row.rich_text = item.richText;
    }
    rowsToInsert.push(row);
  }

  const { data, error } = await client.from('blocks').insert(rowsToInsert).select('*');
  assertNoDbError(error, 'Failed to add blocks');

  const inserted = ((data ?? []) as Block[]).map(serializeBlock);
  inserted.sort((a, b) => a.position - b.position);

  const fileBlockPairs = inserted.flatMap((b) => {
    if (b.type === 'file' && typeof b.content?.file_id === 'string' && b.content.file_id) {
      return [{ blockId: b.id, fileId: String(b.content.file_id) }];
    }
    if (b.type === 'file_folder' && Array.isArray(b.content?.items)) {
      return (b.content.items as Array<{ file_id?: unknown }>)
        .map((item) => (typeof item?.file_id === 'string' ? item.file_id.trim() : ''))
        .filter(Boolean)
        .map((fileId) => ({ blockId: b.id, fileId }));
    }
    if (b.type === 'columns' && Array.isArray(b.content?.columns)) {
      return (b.content.columns as Array<{ items?: Array<{ file_id?: unknown }> }>)
        .flatMap((col) =>
          Array.isArray(col?.items)
            ? col.items
                .map((it) => (typeof it?.file_id === 'string' ? it.file_id.trim() : ''))
                .filter(Boolean)
            : []
        )
        .map((fileId) => ({ blockId: b.id, fileId }));
    }
    return [];
  });

  if (fileBlockPairs.length > 0) {
    const fileIds = Array.from(new Set(fileBlockPairs.map((p) => p.fileId)));
    const { data: unlinkedRows } = await client
      .from('files')
      .select('id, page_id')
      .in('id', fileIds);
    if (Array.isArray(unlinkedRows)) {
      const unlinkedIds = new Set(
        (unlinkedRows as Array<{ id: string; page_id: string | null }>)
          .filter((r) => !r.page_id)
          .map((r) => r.id)
      );
      for (const pair of fileBlockPairs) {
        if (!unlinkedIds.has(pair.fileId)) continue;
        unlinkedIds.delete(pair.fileId);
        await client
          .from('files')
          .update({ page_id: pageId, block_id: pair.blockId })
          .eq('id', pair.fileId);
      }
    }
  }

  if (inserted.some((b) => extractTextFromBlockContent(b.content).includes('@') || Array.isArray(b.rich_text))) {
    try {
      const { data: emailRows } = await client.from('allowed_emails').select('email');
      const members = ((emailRows ?? []) as Array<{ email: string }>).map((r) => r.email).filter(Boolean);
      if (members.length > 0) {
        for (const b of inserted) {
          const mentioned = extractMentionedEmails(
            { content: b.content, richText: b.rich_text ?? null },
            members
          );
          if (mentioned.length === 0) continue;
          const snippet = extractTextFromBlockContent(b.content).trim().slice(0, 160);
          for (const email of mentioned) {
            await logActivity(
              {
                entity_type: 'page',
                entity_id: pageId,
                actor,
                action: 'mention_in_page',
                diff: {
                  mentioned_email: email,
                  snippet,
                  block_id: b.id,
                },
              },
              client
            );
          }
        }
      }
    } catch {
      // Best-effort mention notifications.
    }
  }

  return inserted;
}

async function assertBlockPageWritable(client: WorkspaceDb, pageId: string | undefined): Promise<void> {
  if (!pageId) return;
  const { data, error } = await client
    .from('pages')
    .select('id, archived')
    .eq('id', pageId)
    .maybeSingle();
  assertNoDbError(error, 'Failed to load block page');
  if (data) {
    assertPageNotTrashed(data as Pick<Page, 'archived'>, 'write');
  }
}

export async function updateBlock(
  blockId: string,
  patch: { type?: BlockType; content?: unknown; rich_text?: RichTextSpan[] | null; position?: number },
  db?: WorkspaceClient,
  actor?: string
): Promise<Block> {
  const client = resolveDb(db);
  const { data: existingData, error: fetchError } = await client
    .from('blocks')
    .select('*')
    .eq('id', blockId)
    .maybeSingle();

  assertNoDbError(fetchError, 'Failed to load block');
  if (!existingData) {
    throw new HttpError(404, 'Block not found', 'NOT_FOUND');
  }

  const existing = existingData as Block;
  await assertBlockPageWritable(client, existing.page_id);
  const nextType = patch.type ?? existing.type;
  const updates: Record<string, unknown> = {};

  let nextContent = existing.content;
  if (patch.type !== undefined) {
    updates.type = nextType;
  }
  if (patch.type !== undefined || patch.content !== undefined) {
    const rawContent = patch.content !== undefined ? patch.content : existing.content;
    nextContent = validateBlockContent(nextType, rawContent);
    updates.content = nextContent;
  }
  if (patch.rich_text !== undefined) {
    updates.rich_text = validateRichTextInput(patch.rich_text, nextType, nextContent);
  } else if (patch.type !== undefined || patch.content !== undefined) {
    // Updating content without rich_text resets rich_text to null so stale spans never linger.
    updates.rich_text = null;
  }
  if (patch.position !== undefined) {
    if (typeof patch.position !== 'number' || !Number.isFinite(patch.position)) {
      throw new HttpError(400, 'Block position must be a finite number', 'VALIDATION_ERROR');
    }
    updates.position = patch.position;
  }

  if (Object.keys(updates).length === 0) {
    return serializeBlock(existing);
  }

  const { data, error } = await client
    .from('blocks')
    .update(updates)
    .eq('id', blockId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update block');
  const updated = serializeBlock(data as Block);

  if (actor && (patch.content !== undefined || patch.rich_text !== undefined)) {
    const hasPotentialMention =
      extractTextFromBlockContent(updated.content).includes('@') || Array.isArray(updated.rich_text);
    if (hasPotentialMention) {
      try {
        const { data: emailRows } = await client.from('allowed_emails').select('email');
        const members = ((emailRows ?? []) as Array<{ email: string }>).map((r) => r.email).filter(Boolean);
        if (members.length > 0) {
          const prevSet = new Set(
            extractMentionedEmails(
              { content: existing.content, richText: existing.rich_text ?? null },
              members
            )
          );
          const nextMentions = extractMentionedEmails(
            { content: updated.content, richText: updated.rich_text ?? null },
            members
          );
          const newlyMentioned = nextMentions.filter((e) => !prevSet.has(e));
          if (newlyMentioned.length > 0) {
            const snippet = extractTextFromBlockContent(updated.content).trim().slice(0, 160);
            for (const email of newlyMentioned) {
              await logActivity(
                {
                  entity_type: 'page',
                  entity_id: updated.page_id,
                  actor,
                  action: 'mention_in_page',
                  diff: {
                    mentioned_email: email,
                    snippet,
                    block_id: updated.id,
                  },
                },
                client
              );
            }
          }
        }
      } catch {
        // Best-effort mention notifications.
      }
    }
  }

  return updated;
}

export async function deleteBlock(blockId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  const { data, error: fetchError } = await client
    .from('blocks')
    .select('id, page_id')
    .eq('id', blockId)
    .maybeSingle();

  assertNoDbError(fetchError, 'Failed to load block');
  if (!data) {
    throw new HttpError(404, 'Block not found', 'NOT_FOUND');
  }
  await assertBlockPageWritable(client, (data as { page_id: string }).page_id);

  const { error } = await client.from('blocks').delete().eq('id', blockId);
  assertNoDbError(error, 'Failed to delete block');
}

export async function reorderBlocks(
  pageId: string,
  orderedBlockIds: string[],
  db?: WorkspaceClient
): Promise<Block[]> {
  if (!Array.isArray(orderedBlockIds)) {
    throw new HttpError(400, 'orderedBlockIds must be an array', 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
  await requireLivePage(client, pageId, 'write');
  const existingBlocks = await listBlocks(pageId, client);
  const byId = new Map(existingBlocks.map((b) => [b.id, b]));

  const seen = new Set<string>();
  const finalOrder: Block[] = [];

  for (const id of orderedBlockIds) {
    if (typeof id !== 'string' || seen.has(id)) {
      throw new HttpError(400, 'Duplicate or invalid block id in orderedBlockIds', 'VALIDATION_ERROR');
    }
    const found = byId.get(id);
    if (!found) {
      throw new HttpError(400, `Block "${id}" does not belong to page "${pageId}"`, 'VALIDATION_ERROR');
    }
    seen.add(id);
    finalOrder.push(found);
  }

  for (const blk of existingBlocks) {
    if (!seen.has(blk.id)) {
      finalOrder.push(blk);
    }
  }

  const updated: Block[] = [];
  for (let i = 0; i < finalOrder.length; i++) {
    const blk = finalOrder[i];
    if (blk.position === i) {
      updated.push(blk);
      continue;
    }
    const { data, error } = await client
      .from('blocks')
      .update({ position: i })
      .eq('id', blk.id)
      .select('*')
      .single();
    assertNoDbError(error, 'Failed to reorder block');
    updated.push(data as Block);
  }

  return updated.map(serializeBlock);
}

export interface BatchSaveBlocksInput {
  delete?: string[];
  create?: Array<{
    id?: string;
    type: BlockType;
    content?: unknown;
    rich_text?: RichTextSpan[] | null;
    position: number;
  }>;
  update?: Array<{
    id: string;
    type?: BlockType;
    content?: unknown;
    rich_text?: RichTextSpan[] | null;
  }>;
  reorder?: Array<{ id: string; position: number }>;
}

/**
 * Apply a TipTap editor SaveOps batch in order: delete -> create -> update -> reorder.
 * Fractional positions are allowed on both create and reorder.
 */
export async function batchSaveBlocks(
  pageId: string,
  ops: BatchSaveBlocksInput,
  actor: string,
  db?: WorkspaceClient
): Promise<Block[]> {
  if (!isPlainObject(ops)) {
    throw new HttpError(400, 'Batch payload must be an object', 'VALIDATION_ERROR');
  }
  const deleteIds = ops.delete ?? [];
  const createItems = ops.create ?? [];
  const updateItems = ops.update ?? [];
  const reorderItems = ops.reorder ?? [];

  if (!Array.isArray(deleteIds) || !Array.isArray(createItems) || !Array.isArray(updateItems) || !Array.isArray(reorderItems)) {
    throw new HttpError(400, 'Batch fields delete, create, update and reorder must be arrays', 'VALIDATION_ERROR');
  }
  for (const id of deleteIds) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new HttpError(400, 'Each delete id must be a non-empty string', 'VALIDATION_ERROR');
    }
  }
  for (const item of createItems) {
    if (!isPlainObject(item) || typeof item.position !== 'number' || !Number.isFinite(item.position)) {
      throw new HttpError(400, 'Each create item must have a finite numeric position', 'VALIDATION_ERROR');
    }
  }
  for (const item of updateItems) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || !item.id.trim()) {
      throw new HttpError(400, 'Each update item must have a non-empty string id', 'VALIDATION_ERROR');
    }
  }
  for (const item of reorderItems) {
    if (
      !isPlainObject(item) ||
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      typeof item.position !== 'number' ||
      !Number.isFinite(item.position)
    ) {
      throw new HttpError(400, 'Each reorder item must have a string id and finite numeric position', 'VALIDATION_ERROR');
    }
  }

  const client = resolveDb(db);
  await requireLivePage(client, pageId, 'write');

  if (deleteIds.length > 0) {
    const { error: delError } = await client
      .from('blocks')
      .delete()
      .eq('page_id', pageId)
      .in('id', deleteIds);
    assertNoDbError(delError, 'Failed to delete blocks in batch');
  }

  if (createItems.length > 0) {
    await addBlocks(pageId, createItems, actor, client);
  }

  for (const item of updateItems) {
    await updateBlock(
      item.id,
      {
        type: item.type,
        content: item.content,
        rich_text: item.rich_text,
      },
      client,
      actor
    );
  }

  for (const item of reorderItems) {
    const { error: reorderError } = await client
      .from('blocks')
      .update({ position: item.position })
      .eq('id', item.id)
      .eq('page_id', pageId);
    assertNoDbError(reorderError, 'Failed to reorder block in batch');
  }

  return listBlocks(pageId, client);
}

export async function applyTemplate(
  templateId: string,
  target: { page_id?: string; parent_id?: string | null; title?: string; actor: string },
  db?: WorkspaceClient
): Promise<{ page: Page; blocks: Block[] }> {
  const client = resolveDb(db);
  const template = await requireLivePage(client, templateId, 'read', 'Template not found');

  const { data: tplBlocksData, error: tplBlocksError } = await client
    .from('blocks')
    .select('*')
    .eq('page_id', templateId)
    .order('position', { ascending: true });

  assertNoDbError(tplBlocksError, 'Failed to load template blocks');
  const templateBlocks = (tplBlocksData ?? []) as Block[];

  const targetPage = target.page_id
    ? await requireLivePage(client, target.page_id, 'write', 'Target page not found')
    : await createPage(
        {
          title: target.title?.trim() || template.title || 'Untitled',
          parent_id: target.parent_id ?? null,
          icon: template.icon,
          is_template: false,
          actor: target.actor,
        },
        client
      );

  const cloned = await addBlocks(
    targetPage.id,
    templateBlocks.map((b) => ({
      type: b.type,
      content: structuredClone(b.content),
    })),
    target.actor,
    client
  );

  return { page: targetPage, blocks: cloned };
}

export async function listReminders(
  opts: { completed?: boolean; before?: string; after?: string } = {},
  db?: WorkspaceClient
): Promise<Array<{ block_id: string; page_id: string; page_title: string; content: ReminderContent }>> {
  let beforeMs: number | null = null;
  let afterMs: number | null = null;

  if (opts.before !== undefined) {
    beforeMs = Date.parse(opts.before);
    if (Number.isNaN(beforeMs)) {
      throw new HttpError(400, 'Invalid "before" date filter', 'VALIDATION_ERROR');
    }
  }
  if (opts.after !== undefined) {
    afterMs = Date.parse(opts.after);
    if (Number.isNaN(afterMs)) {
      throw new HttpError(400, 'Invalid "after" date filter', 'VALIDATION_ERROR');
    }
  }

  const client = resolveDb(db);
  const [blocksRes, pagesRes] = await Promise.all([
    client.from('blocks').select('*').eq('type', 'reminder'),
    client.from('pages').select('id, title, properties').eq('archived', false),
  ]);

  assertNoDbError(blocksRes.error, 'Failed to list reminder blocks');
  assertNoDbError(pagesRes.error, 'Failed to load pages for reminders');

  const pageTitles = new Map<string, string>();
  const activePages = (pagesRes.data ?? []) as Array<{
    id: string;
    title: string;
    properties?: Record<string, unknown>;
  }>;
  for (const page of activePages) {
    pageTitles.set(page.id, page.title);
  }

  const results: Array<{
    block_id: string;
    page_id: string;
    page_title: string;
    content: ReminderContent;
  }> = [];

  for (const blk of (blocksRes.data ?? []) as Block[]) {
    const pageTitle = pageTitles.get(blk.page_id);
    if (pageTitle === undefined) {
      continue;
    }

    const content = validateBlockContent('reminder', blk.content) as unknown as ReminderContent;

    if (opts.completed !== undefined && content.completed !== opts.completed) {
      continue;
    }

    if (beforeMs !== null || afterMs !== null) {
      if (!content.due_at) {
        continue;
      }
      const dueMs = Date.parse(content.due_at);
      if (beforeMs !== null && dueMs > beforeMs) {
        continue;
      }
      if (afterMs !== null && dueMs < afterMs) {
        continue;
      }
    }

    results.push({
      block_id: blk.id,
      page_id: blk.page_id,
      page_title: pageTitle,
      content,
    });
  }

  for (const page of activePages) {
    const props = page.properties;
    if (!props || typeof props !== 'object') continue;
    const dueRaw = props.due_date;
    if (typeof dueRaw !== 'string' || !dueRaw.trim() || Number.isNaN(Date.parse(dueRaw))) {
      continue;
    }
    const statusRaw = typeof props.status === 'string' ? props.status.trim().toLowerCase() : '';
    const isCompleted = statusRaw === 'done' || statusRaw === 'completed' || statusRaw === 'closed';
    if (opts.completed !== undefined && isCompleted !== opts.completed) {
      continue;
    }
    const dueMs = Date.parse(dueRaw);
    if (beforeMs !== null && dueMs > beforeMs) continue;
    if (afterMs !== null && dueMs < afterMs) continue;

    results.push({
      block_id: `page:${page.id}`,
      page_id: page.id,
      page_title: page.title,
      content: {
        title: page.title,
        due_at: dueRaw,
        completed: isCompleted,
      },
    });
  }

  results.sort((a, b) => {
    const aDue = a.content.due_at;
    const bDue = b.content.due_at;
    if (aDue === null && bDue === null) return 0;
    if (aDue === null) return 1;
    if (bDue === null) return -1;
    return Date.parse(aDue) - Date.parse(bDue);
  });

  return results;
}

const IGNORED_SEARCH_KEYS = new Set(['id', 'child_page_id', 'file_id']);

function collectSearchText(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    if (value) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectSearchText(item, out);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, val] of Object.entries(value)) {
      if (IGNORED_SEARCH_KEYS.has(key)) continue;
      collectSearchText(val, out);
    }
  }
}

export async function searchWorkspace(
  query: string,
  db?: WorkspaceClient
): Promise<{ pages: Page[]; blocks: Block[]; files: FileRecord[] }> {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!needle) {
    return { pages: [], blocks: [], files: [] };
  }

  const client = resolveDb(db);
  const [pagesRes, blocksRes, filesRes] = await Promise.all([
    client.from('pages').select('*').eq('archived', false).order('position', { ascending: true }),
    client.from('blocks').select('*').order('position', { ascending: true }),
    client.from('files').select('*').order('created_at', { ascending: true }),
  ]);

  assertNoDbError(pagesRes.error, 'Failed to search pages');
  assertNoDbError(blocksRes.error, 'Failed to search blocks');
  assertNoDbError(filesRes.error, 'Failed to search files');

  const allActivePages = (pagesRes.data ?? []) as Page[];
  const activePageIds = new Set(allActivePages.map((p) => p.id));

  const pages = allActivePages.filter((p) => p.title.toLowerCase().includes(needle));

  const blocks = ((blocksRes.data ?? []) as Block[]).filter((blk) => {
    if (!activePageIds.has(blk.page_id)) {
      return false;
    }
    const parts: string[] = [];
    collectSearchText(blk.content, parts);
    return parts.some((part) => part.toLowerCase().includes(needle));
  });

  const files = ((filesRes.data ?? []) as FileRecord[]).filter((file) => {
    if (file.page_id !== null && !activePageIds.has(file.page_id)) {
      return false;
    }
    return file.name.toLowerCase().includes(needle);
  });

  return { pages, blocks, files };
}

export async function logActivity(
  entry: {
    entity_type: string;
    entity_id: string;
    actor: string;
    action: string;
    diff?: Record<string, unknown>;
  },
  db?: WorkspaceClient
): Promise<void> {
  try {
    const client = resolveDb(db);
    await client.from('activity_log').insert({
      entity_type: entry.entity_type,
      entity_id: entry.entity_id,
      actor: entry.actor,
      action: entry.action,
      diff: entry.diff ?? {},
    });
  } catch {
    // Best-effort audit logging so mock DBs without activity_log table don't fail.
  }
}

export async function listActivity(
  opts: { entity_id?: string; limit?: number } = {},
  db?: WorkspaceClient
): Promise<ActivityLogEntry[]> {
  const client = resolveDb(db);
  let query = client.from('activity_log').select('*');
  if (opts.entity_id) {
    query = query.eq('entity_id', opts.entity_id);
  }
  const { data, error } = await query.order('created_at', { ascending: false });
  assertNoDbError(error, 'Failed to list activity log');
  let rows = (data ?? []) as ActivityLogEntry[];

  // Hide activity about pages that are currently in Trash.
  const { data: trashed, error: trashError } = await client
    .from('pages')
    .select('id')
    .eq('archived', true);
  assertNoDbError(trashError, 'Failed to load trashed pages');
  const trashedIds = new Set(((trashed ?? []) as Array<{ id: string }>).map((p) => p.id));
  if (trashedIds.size > 0) {
    rows = rows.filter((entry) => !trashedIds.has(entry.entity_id));
  }

  const limit = typeof opts.limit === 'number' && opts.limit > 0 ? opts.limit : 50;
  return rows.slice(0, limit);
}

export async function deleteActivity(activityId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  const { data: existing, error: fetchError } = await client
    .from('activity_log')
    .select('id')
    .eq('id', activityId)
    .maybeSingle();
  assertNoDbError(fetchError, 'Failed to look up activity entry');
  if (!existing) {
    throw new HttpError(404, 'Activity entry not found', 'NOT_FOUND');
  }
  const { error } = await client.from('activity_log').delete().eq('id', activityId);
  assertNoDbError(error, 'Failed to delete activity entry');
}

export async function deleteActivities(ids: readonly string[], db?: WorkspaceClient): Promise<number> {
  const cleanIds = ids.map((id) => id.trim()).filter(Boolean);
  if (cleanIds.length === 0) return 0;
  const client = resolveDb(db);
  const { error } = await client.from('activity_log').delete().in('id', cleanIds);
  assertNoDbError(error, 'Failed to delete activity entries');
  return cleanIds.length;
}

function matchesFilter(page: Page, filter: DatabaseFilter): boolean {
  const props = page.properties ?? {};
  const val = filter.property_id === 'title' ? page.title : props[filter.property_id];

  switch (filter.operator) {
    case 'is_empty':
      return val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
    case 'is_not_empty':
      return !(val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0));
    case 'equals':
      if (Array.isArray(val)) return val.includes(filter.value);
      return val === filter.value;
    case 'not_equals':
      if (Array.isArray(val)) return !val.includes(filter.value);
      return val !== filter.value;
    case 'contains': {
      const needle = String(filter.value ?? '').toLowerCase();
      if (Array.isArray(val)) return val.some((v) => String(v).toLowerCase().includes(needle));
      return String(val ?? '').toLowerCase().includes(needle);
    }
    case 'before': {
      if (typeof val !== 'string' || typeof filter.value !== 'string') return false;
      return Date.parse(val) < Date.parse(filter.value);
    }
    case 'after': {
      if (typeof val !== 'string' || typeof filter.value !== 'string') return false;
      return Date.parse(val) > Date.parse(filter.value);
    }
    default:
      return true;
  }
}

function compareSortValues(aVal: unknown, bVal: unknown, direction: 'asc' | 'desc'): number {
  const mult = direction === 'desc' ? -1 : 1;
  const aEmpty = aVal === undefined || aVal === null || aVal === '';
  const bEmpty = bVal === undefined || bVal === null || bVal === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (typeof aVal === 'number' && typeof bVal === 'number') {
    return (aVal - bVal) * mult;
  }
  if (typeof aVal === 'boolean' && typeof bVal === 'boolean') {
    return (Number(aVal) - Number(bVal)) * mult;
  }
  return String(aVal).localeCompare(String(bVal)) * mult;
}

export async function queryDatabaseItems(
  databaseId: string,
  opts: {
    filters?: DatabaseFilter[];
    sorts?: DatabaseSort[];
    search?: string;
    limit?: number;
  } = {},
  db?: WorkspaceClient
): Promise<{ database: Page; items: Page[] }> {
  const client = resolveDb(db);
  const database = await requireLivePage(client, databaseId, 'read', 'Database page not found');

  const { data, error } = await client
    .from('pages')
    .select('*')
    .eq('parent_id', databaseId)
    .eq('archived', false)
    .order('position', { ascending: true });

  assertNoDbError(error, 'Failed to query database items');
  let items = (data ?? []) as Page[];

  if (opts.search && opts.search.trim()) {
    const needle = opts.search.trim().toLowerCase();
    items = items.filter((item) => {
      if (item.title.toLowerCase().includes(needle)) return true;
      return Object.values(item.properties ?? {}).some((v) =>
        String(v ?? '').toLowerCase().includes(needle)
      );
    });
  }

  if (opts.filters && opts.filters.length > 0) {
    items = items.filter((item) => opts.filters!.every((f) => matchesFilter(item, f)));
  }

  if (opts.sorts && opts.sorts.length > 0) {
    items = [...items].sort((a, b) => {
      for (const s of opts.sorts!) {
        const aVal =
          s.property_id === 'title'
            ? a.title
            : s.property_id === 'created_at'
            ? a.created_at
            : s.property_id === 'updated_at'
            ? a.updated_at
            : (a.properties ?? {})[s.property_id];
        const bVal =
          s.property_id === 'title'
            ? b.title
            : s.property_id === 'created_at'
            ? b.created_at
            : s.property_id === 'updated_at'
            ? b.updated_at
            : (b.properties ?? {})[s.property_id];
        const cmp = compareSortValues(aVal, bVal, s.direction);
        if (cmp !== 0) return cmp;
      }
      return 0;
    });
  }

  if (typeof opts.limit === 'number' && opts.limit > 0) {
    items = items.slice(0, opts.limit);
  }

  return { database, items };
}

export async function createDatabaseItem(
  databaseId: string,
  input: {
    title: string;
    icon?: string | null;
    properties?: Record<string, unknown>;
    blocks?: Array<{ type: BlockType; content?: Record<string, unknown>; position?: number }>;
    actor: string;
  },
  db?: WorkspaceClient
): Promise<{ page: Page; blocks: Block[] }> {
  const client = resolveDb(db);
  const database = await requireLivePage(client, databaseId, 'write', 'Database page not found');
  const schema = database.database_schema ?? { properties: [] };
  const validatedProps = validatePageProperties(schema, input.properties ?? {});

  const page = await createPage(
    {
      title: input.title,
      parent_id: databaseId,
      icon: input.icon ?? null,
      properties: validatedProps,
      actor: input.actor,
    },
    client
  );

  let blocks: Block[] = [];
  if (input.blocks && input.blocks.length > 0) {
    blocks = await addBlocks(page.id, input.blocks, input.actor, client);
  }

  await logActivity(
    {
      entity_type: 'page',
      entity_id: page.id,
      actor: input.actor,
      action: 'create_database_item',
      diff: { database_id: databaseId, title: page.title, properties: validatedProps },
    },
    client
  );

  return { page, blocks };
}

export async function updatePageProperties(
  pageId: string,
  patch: Record<string, unknown>,
  actor: string,
  db?: WorkspaceClient
): Promise<Page> {
  const client = resolveDb(db);
  const existing = await requireLivePage(client, pageId, 'write');

  let schema: DatabaseSchema = { properties: [] };
  if (existing.parent_id) {
    const parent = await requirePageExists(client, existing.parent_id);
    if (parent.database_schema) {
      schema = parent.database_schema;
    }
  }

  const merged = { ...(existing.properties ?? {}), ...patch };
  const validated = validatePageProperties(schema, merged);

  const { data, error } = await client
    .from('pages')
    .update({ properties: validated, updated_by: actor })
    .eq('id', pageId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update page properties');

  await logActivity(
    {
      entity_type: 'page',
      entity_id: pageId,
      actor,
      action: 'update_properties',
      diff: { before: existing.properties ?? {}, patch, after: validated },
    },
    client
  );

  return data as Page;
}

export async function listDatabaseViews(
  databaseId: string,
  db?: WorkspaceClient
): Promise<DatabaseView[]> {
  const client = resolveDb(db);
  await requireLivePage(client, databaseId, 'read', 'Database page not found');
  const { data, error } = await client
    .from('database_views')
    .select('*')
    .eq('database_id', databaseId)
    .order('position', { ascending: true });

  assertNoDbError(error, 'Failed to list database views');
  return (data ?? []) as DatabaseView[];
}

export async function createDatabaseView(
  databaseId: string,
  input: {
    name?: string;
    view_type?: DatabaseViewType;
    config?: DatabaseViewConfig;
    position?: number;
  },
  db?: WorkspaceClient
): Promise<DatabaseView> {
  const client = resolveDb(db);
  await requireLivePage(client, databaseId, 'write', 'Database page not found');

  const viewType = input.view_type ?? 'table';
  if (!DATABASE_VIEW_TYPES.includes(viewType)) {
    throw new HttpError(400, `Invalid view_type: ${viewType}`, 'VALIDATION_ERROR');
  }

  const existing = await listDatabaseViews(databaseId, client);
  const position =
    typeof input.position === 'number' && Number.isFinite(input.position)
      ? input.position
      : existing.length;

  const { data, error } = await client
    .from('database_views')
    .insert({
      database_id: databaseId,
      name: (input.name ?? '').trim() || `${viewType[0].toUpperCase()}${viewType.slice(1)} View`,
      view_type: viewType,
      config: input.config ?? {},
      position,
    })
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to create database view');
  return data as DatabaseView;
}

export async function updateDatabaseView(
  viewId: string,
  patch: {
    name?: string;
    view_type?: DatabaseViewType;
    config?: DatabaseViewConfig;
    position?: number;
  },
  db?: WorkspaceClient
): Promise<DatabaseView> {
  const client = resolveDb(db);
  await assertViewDatabaseWritable(client, viewId);
  const updates: Record<string, unknown> = {};
  if (patch.name !== undefined) updates.name = patch.name.trim() || 'View';
  if (patch.view_type !== undefined) {
    if (!DATABASE_VIEW_TYPES.includes(patch.view_type)) {
      throw new HttpError(400, `Invalid view_type: ${patch.view_type}`, 'VALIDATION_ERROR');
    }
    updates.view_type = patch.view_type;
  }
  if (patch.config !== undefined) updates.config = patch.config;
  if (patch.position !== undefined) updates.position = patch.position;

  const { data, error } = await client
    .from('database_views')
    .update(updates)
    .eq('id', viewId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update database view');
  if (!data) throw new HttpError(404, 'Database view not found', 'NOT_FOUND');
  return data as DatabaseView;
}

async function assertViewDatabaseWritable(client: WorkspaceDb, viewId: string): Promise<void> {
  const { data, error } = await client
    .from('database_views')
    .select('id, database_id')
    .eq('id', viewId)
    .maybeSingle();
  assertNoDbError(error, 'Failed to load database view');
  if (data) {
    await assertBlockPageWritable(client, (data as { database_id: string }).database_id);
  }
}

export async function deleteDatabaseView(viewId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  await assertViewDatabaseWritable(client, viewId);
  const { error } = await client.from('database_views').delete().eq('id', viewId);
  assertNoDbError(error, 'Failed to delete database view');
}

export async function migrateKanbanBlockToDatabase(
  blockId: string,
  actor: string,
  db?: WorkspaceClient
): Promise<{ database: Page; itemsCreated: number }> {
  const client = resolveDb(db);
  const { data: blk, error } = await client
    .from('blocks')
    .select('*')
    .eq('id', blockId)
    .maybeSingle();

  assertNoDbError(error, 'Failed to fetch kanban block');
  if (!blk) throw new HttpError(404, 'Block not found', 'NOT_FOUND');
  const block = blk as Block;
  await assertBlockPageWritable(client, block.page_id);
  if (block.type !== 'kanban') {
    throw new HttpError(400, 'Block is not a kanban board', 'VALIDATION_ERROR');
  }

  const content = validateBlockContent('kanban', block.content) as {
    title: string;
    columns: Array<{
      id: string;
      title: string;
      cards: Array<{
        id: string;
        title: string;
        description?: string;
        tags?: string[];
        due_date?: string | null;
      }>;
    }>;
  };

  const baseSchema = createDefaultProjectDatabaseSchema();
  const statusProp = baseSchema.properties.find((p) => p.id === 'status');
  if (statusProp && content.columns.length > 0) {
    statusProp.options = content.columns.map((col) => ({
      id: col.id,
      label: col.title,
    }));
  }

  const database = await createPage(
    {
      title: content.title || 'Project Board',
      parent_id: block.page_id,
      icon: '🗂️',
      is_database: true,
      database_schema: baseSchema,
      actor,
    },
    client
  );

  await createDatabaseView(
    database.id,
    { name: 'Board', view_type: 'board', config: { group_by: 'status' } },
    client
  );

  let itemsCreated = 0;
  for (const col of content.columns) {
    for (const card of col.cards) {
      const blocks: Array<{ type: BlockType; content?: Record<string, unknown> }> = [];
      if (card.description) {
        blocks.push({ type: 'paragraph', content: { text: card.description } });
      }
      await createDatabaseItem(
        database.id,
        {
          title: card.title || 'Untitled task',
          properties: {
            status: col.id,
            due_date: card.due_date ?? null,
            tags: card.tags ?? [],
          },
          blocks,
          actor,
        },
        client
      );
      itemsCreated++;
    }
  }

  await updateBlock(
    block.id,
    {
      type: 'database_view',
      content: { database_id: database.id, view_id: null },
    },
    client
  );

  return { database, itemsCreated };
}

/**
 * Duplicate a live page and its blocks as a sibling under the same parent.
 */
export async function duplicatePage(
  pageId: string,
  actor: string,
  db?: WorkspaceClient
): Promise<{ page: Page; blocks: Block[] }> {
  const client = resolveDb(db);
  const { page: source, blocks: sourceBlocks } = await getPageWithBlocks(pageId, client);

  const created = await createPage(
    {
      title: `${source.title || 'Untitled'} (Copy)`,
      parent_id: source.parent_id,
      icon: source.icon,
      is_template: source.is_template,
      is_database: source.is_database,
      database_schema: source.database_schema,
      properties: source.properties,
      actor,
    },
    client
  );

  // Preserve cover and page settings if present.
  let finalPage = created;
  if (source.cover_url || source.page_settings || source.cover_position !== undefined) {
    finalPage = await updatePage(
      created.id,
      {
        cover_url: source.cover_url ?? null,
        cover_position: source.cover_position ?? 50,
        page_settings: source.page_settings,
        actor,
      },
      client
    );
  }

  const blockInputs = sourceBlocks.map((b, i) => ({
    type: b.type,
    content: b.content,
    rich_text: b.rich_text ?? null,
    position: i,
  }));

  const clonedBlocks =
    blockInputs.length > 0 ? await addBlocks(finalPage.id, blockInputs, actor, client) : [];

  return { page: finalPage, blocks: clonedBlocks };
}

/**
 * List live pages whose blocks link to or embed `pageId` (via child_page, database_view, or inline page link).
 */
export async function listBacklinks(
  pageId: string,
  db?: WorkspaceClient
): Promise<BacklinkItem[]> {
  const client = resolveDb(db);
  await requireLivePage(client, pageId, 'read');

  const [pagesRes, blocksRes] = await Promise.all([
    client.from('pages').select('id, title, icon, archived').eq('archived', false),
    client.from('blocks').select('id, page_id, type, content, rich_text'),
  ]);

  assertNoDbError(pagesRes.error, 'Failed to list pages for backlinks');
  assertNoDbError(blocksRes.error, 'Failed to list blocks for backlinks');

  const pageMap = new Map<string, { title: string; icon: string | null }>();
  for (const p of (pagesRes.data ?? []) as Array<{ id: string; title: string; icon: string | null }>) {
    pageMap.set(p.id, { title: p.title, icon: p.icon });
  }

  const targetHref = `#page:${pageId}`;
  const out: BacklinkItem[] = [];
  const seenPages = new Set<string>();

  for (const b of (blocksRes.data ?? []) as Block[]) {
    if (b.page_id === pageId || seenPages.has(b.page_id)) continue;
    const owner = pageMap.get(b.page_id);
    if (!owner) continue;

    const c = b.content ?? {};
    const matchesChild = b.type === 'child_page' && c.child_page_id === pageId;
    const matchesDb = b.type === 'database_view' && c.database_id === pageId;
    const matchesSpan =
      Array.isArray(b.rich_text) && b.rich_text.some((s) => s.href === targetHref);
    const text = typeof c.text === 'string' ? c.text : typeof c.title === 'string' ? c.title : '';
    const matchesText = text.includes(pageId);

    if (matchesChild || matchesDb || matchesSpan || matchesText) {
      seenPages.add(b.page_id);
      out.push({
        page_id: b.page_id,
        page_title: owner.title || 'Untitled',
        page_icon: owner.icon ?? null,
        block_id: b.id,
        snippet: text.slice(0, 120) || (matchesChild ? 'Embedded sub-page' : 'Linked reference'),
      });
    }
  }

  return out;
}
