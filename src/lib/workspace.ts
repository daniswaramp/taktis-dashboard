import type { SupabaseClient } from '@supabase/supabase-js';
import { getServiceClient } from './supabase';
import {
  HttpError,
  validateBlockContent,
  type Block,
  type BlockType,
  type BulkPageInput,
  type FileRecord,
  type Page,
  type ReminderContent,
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

function resolveDb(db?: WorkspaceClient): WorkspaceDb {
  const client = db ?? getServiceClient();
  return client as unknown as WorkspaceDb;
}

function assertNoDbError(error: WorkspaceQueryError | null, context: string): void {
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

/**
 * Lists workspace pages ordered by position ascending.
 */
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

/**
 * Fetches a single page along with its ordered blocks and linked files.
 */
export async function getPageWithBlocks(
  pageId: string,
  db?: WorkspaceClient
): Promise<{ page: Page; blocks: Block[]; files: FileRecord[] }> {
  const client = resolveDb(db);
  const page = await requirePageExists(client, pageId);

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

  return {
    page,
    blocks: (blocksRes.data ?? []) as Block[],
    files: (filesRes.data ?? []) as FileRecord[],
  };
}

/**
 * Creates a single page.
 */
export async function createPage(
  input: {
    title?: string;
    parent_id?: string | null;
    icon?: string | null;
    is_template?: boolean;
    position?: number;
    actor: string;
  },
  db?: WorkspaceClient
): Promise<Page> {
  const client = resolveDb(db);
  const parentId = input.parent_id ?? null;

  if (parentId !== null) {
    await requirePageExists(client, parentId, 'Parent page not found');
  }

  const position =
    typeof input.position === 'number' && Number.isFinite(input.position)
      ? input.position
      : await getNextPagePosition(client, parentId);

  const { data, error } = await client
    .from('pages')
    .insert({
      parent_id: parentId,
      title: normalizeTitle(input.title, 'Untitled'),
      icon: input.icon ?? null,
      is_template: Boolean(input.is_template),
      archived: false,
      position,
      created_by: input.actor,
    })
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

/**
 * Recursively creates a nested tree of pages and their blocks in one operation.
 */
export async function createPagesBulk(
  items: BulkPageInput[],
  actor: string,
  db?: WorkspaceClient
): Promise<{ pages: Page[]; blocksCreated: number }> {
  validateBulkTree(items);
  const client = resolveDb(db);

  // Verify any explicit root parent_id values before inserting.
  for (const item of items) {
    if (item.parent_id !== undefined && item.parent_id !== null) {
      await requirePageExists(client, item.parent_id, 'Parent page not found');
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

/**
 * Updates page metadata, enforcing non-cyclic parent_id hierarchy.
 */
export async function updatePage(
  pageId: string,
  patch: {
    title?: string;
    icon?: string | null;
    parent_id?: string | null;
    is_template?: boolean;
    archived?: boolean;
    position?: number;
  },
  db?: WorkspaceClient
): Promise<Page> {
  const client = resolveDb(db);
  const existing = await requirePageExists(client, pageId);

  if (patch.parent_id !== undefined && patch.parent_id !== null) {
    if (patch.parent_id === pageId) {
      throw new HttpError(400, 'Page cannot be its own parent', 'CYCLIC_HIERARCHY');
    }

    const { data, error } = await client.from('pages').select('id, parent_id');
    assertNoDbError(error, 'Failed to check page hierarchy');

    const parentMap = new Map<string, string | null>();
    for (const row of (data ?? []) as Array<{ id: string; parent_id: string | null }>) {
      parentMap.set(row.id, row.parent_id ?? null);
    }

    if (!parentMap.has(patch.parent_id)) {
      throw new HttpError(404, 'Parent page not found', 'NOT_FOUND');
    }

    const visited = new Set<string>();
    let currentId: string | null = patch.parent_id;
    while (currentId !== null) {
      if (currentId === pageId) {
        throw new HttpError(400, 'Cyclic parent_id', 'CYCLIC_HIERARCHY');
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
  if (patch.parent_id !== undefined) {
    updates.parent_id = patch.parent_id;
  }
  if (patch.is_template !== undefined) {
    updates.is_template = patch.is_template;
  }
  if (patch.archived !== undefined) {
    updates.archived = patch.archived;
  }
  if (patch.position !== undefined) {
    if (typeof patch.position !== 'number' || !Number.isFinite(patch.position)) {
      throw new HttpError(400, 'position must be a finite number', 'VALIDATION_ERROR');
    }
    updates.position = patch.position;
  }

  if (Object.keys(updates).length === 0) {
    return existing;
  }

  const { data, error } = await client
    .from('pages')
    .update(updates)
    .eq('id', pageId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update page');
  return data as Page;
}

/**
 * Deletes a page (cascading to child pages and blocks via schema).
 */
export async function deletePage(pageId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  await requirePageExists(client, pageId);

  const { error } = await client.from('pages').delete().eq('id', pageId);
  assertNoDbError(error, 'Failed to delete page');
}

/**
 * Lists blocks belonging to a page, ordered by position ascending.
 */
export async function listBlocks(pageId: string, db?: WorkspaceClient): Promise<Block[]> {
  const client = resolveDb(db);
  await requirePageExists(client, pageId);

  const { data, error } = await client
    .from('blocks')
    .select('*')
    .eq('page_id', pageId)
    .order('position', { ascending: true });

  assertNoDbError(error, 'Failed to list blocks');
  return (data ?? []) as Block[];
}

/**
 * Validates and appends blocks to a page, auto-creating child pages when needed.
 */
export async function addBlocks(
  pageId: string,
  blocks: Array<{ type: BlockType; content?: unknown; position?: number }>,
  actor: string,
  db?: WorkspaceClient
): Promise<Block[]> {
  if (!Array.isArray(blocks)) {
    throw new HttpError(400, 'blocks must be an array', 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
  await requirePageExists(client, pageId);

  if (blocks.length === 0) {
    return [];
  }

  // Pass 1: validate all inputs before auto-creating any child pages.
  const prevalidated = blocks.map((blk) => {
    if (!isPlainObject(blk)) {
      throw new HttpError(400, 'Each block must be an object', 'VALIDATION_ERROR');
    }
    if (blk.position !== undefined && (typeof blk.position !== 'number' || !Number.isFinite(blk.position))) {
      throw new HttpError(400, 'Block position must be a finite number', 'VALIDATION_ERROR');
    }
    const autoChild = isAutoChildPageBlock(blk.type, blk.content);
    const validatedContent = autoChild ? null : validateBlockContent(blk.type, blk.content);
    return { blk, autoChild, validatedContent };
  });

  const needsNextPos = prevalidated.some(
    (item) => typeof item.blk.position !== 'number' || !Number.isFinite(item.blk.position)
  );
  let nextPos = needsNextPos ? await getNextBlockPosition(client, pageId) : 0;

  // Pass 2: materialize auto-created child pages and build insert rows.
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

    rowsToInsert.push({
      page_id: pageId,
      type: item.blk.type,
      position,
      content,
    });
  }

  const { data, error } = await client.from('blocks').insert(rowsToInsert).select('*');
  assertNoDbError(error, 'Failed to add blocks');

  const inserted = (data ?? []) as Block[];
  inserted.sort((a, b) => a.position - b.position);
  return inserted;
}

/**
 * Updates a block's type, content, or position, validating content against the resulting type.
 */
export async function updateBlock(
  blockId: string,
  patch: { type?: BlockType; content?: unknown; position?: number },
  db?: WorkspaceClient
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
  const nextType = patch.type ?? existing.type;
  const updates: Record<string, unknown> = {};

  if (patch.type !== undefined) {
    updates.type = nextType;
  }
  if (patch.type !== undefined || patch.content !== undefined) {
    const rawContent = patch.content !== undefined ? patch.content : existing.content;
    updates.content = validateBlockContent(nextType, rawContent);
  }
  if (patch.position !== undefined) {
    if (typeof patch.position !== 'number' || !Number.isFinite(patch.position)) {
      throw new HttpError(400, 'Block position must be a finite number', 'VALIDATION_ERROR');
    }
    updates.position = patch.position;
  }

  if (Object.keys(updates).length === 0) {
    return existing;
  }

  const { data, error } = await client
    .from('blocks')
    .update(updates)
    .eq('id', blockId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update block');
  return data as Block;
}

/**
 * Deletes a single block by ID.
 */
export async function deleteBlock(blockId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  const { data, error: fetchError } = await client
    .from('blocks')
    .select('id')
    .eq('id', blockId)
    .maybeSingle();

  assertNoDbError(fetchError, 'Failed to load block');
  if (!data) {
    throw new HttpError(404, 'Block not found', 'NOT_FOUND');
  }

  const { error } = await client.from('blocks').delete().eq('id', blockId);
  assertNoDbError(error, 'Failed to delete block');
}

/**
 * Reorders blocks within a page according to orderedBlockIds and returns the updated blocks.
 */
export async function reorderBlocks(
  pageId: string,
  orderedBlockIds: string[],
  db?: WorkspaceClient
): Promise<Block[]> {
  if (!Array.isArray(orderedBlockIds)) {
    throw new HttpError(400, 'orderedBlockIds must be an array', 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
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

  return updated;
}

/**
 * Clones a template page's blocks into an existing page or a newly created non-template page.
 */
export async function applyTemplate(
  templateId: string,
  target: { page_id?: string; parent_id?: string | null; title?: string; actor: string },
  db?: WorkspaceClient
): Promise<{ page: Page; blocks: Block[] }> {
  const client = resolveDb(db);
  const template = await requirePageExists(client, templateId, 'Template not found');

  const { data: tplBlocksData, error: tplBlocksError } = await client
    .from('blocks')
    .select('*')
    .eq('page_id', templateId)
    .order('position', { ascending: true });

  assertNoDbError(tplBlocksError, 'Failed to load template blocks');
  const templateBlocks = (tplBlocksData ?? []) as Block[];

  const targetPage = target.page_id
    ? await requirePageExists(client, target.page_id, 'Target page not found')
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

/**
 * Lists reminder blocks across non-archived pages, filtered and sorted by due_at ascending (nulls last).
 */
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
    client.from('pages').select('id, title').eq('archived', false),
  ]);

  assertNoDbError(blocksRes.error, 'Failed to list reminder blocks');
  assertNoDbError(pagesRes.error, 'Failed to load pages for reminders');

  const pageTitles = new Map<string, string>();
  for (const page of (pagesRes.data ?? []) as Array<{ id: string; title: string }>) {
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

/**
 * Case-insensitive substring search across non-archived page titles, block content text, and file names.
 */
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
