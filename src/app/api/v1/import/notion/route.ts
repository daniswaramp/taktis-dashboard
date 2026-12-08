import { jsonError, requireAuth } from '@/lib/auth';
import { uploadFileBuffer } from '@/lib/files';
import { updateImportArchiveStatus, uploadImportArchiveBuffer } from '@/lib/import-archives';
import {
  buildCsvImportPlan,
  buildNotionImportPlan,
  extractNotionZipEntries,
  normalizeNotionPathKey,
  stripNotionId,
  type ParsedBlockInput,
} from '@/lib/notion-import';
import { HttpError, type BlockType } from '@/lib/types';
import {
  addBlocks,
  createDatabaseItem,
  createDatabaseView,
  createPage,
} from '@/lib/workspace';

function resolveBlocks(
  blocks: ParsedBlockInput[],
  uploadedFileIds: Map<string, string>,
  importedPageIds: Map<string, string>
): Array<{ type: BlockType; content: Record<string, unknown> }> {
  return blocks.map((b) => {
    if (b.type === 'file' && typeof b.content._import_path === 'string') {
      const fileId = uploadedFileIds.get(b.content._import_path) ?? null;
      return { type: 'file', content: { file_id: fileId } };
    }
    if (b.type === 'child_page' && typeof b.content._import_page_path === 'string') {
      const childPageId = importedPageIds.get(b.content._import_page_path);
      if (childPageId) {
        return { type: 'child_page', content: { child_page_id: childPageId } };
      }
      const label = typeof b.content._label === 'string' ? b.content._label : 'Linked page';
      return { type: 'paragraph', content: { text: label } };
    }
    return { type: b.type, content: b.content };
  });
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const contentType = (req.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      throw new HttpError(400, 'Expected multipart/form-data with a .zip file', 'VALIDATION_ERROR');
    }

    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      throw new HttpError(400, 'Missing "file" field in form data', 'VALIDATION_ERROR');
    }
    const parentIdRaw = form.get('parent_id');
    const rootParentId =
      typeof parentIdRaw === 'string' && parentIdRaw.trim() ? parentIdRaw.trim() : null;

    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const savedArchive = await uploadImportArchiveBuffer({
      file_name: file.name,
      mime_type: file.type || (file.name.toLowerCase().endsWith('.csv') ? 'text/csv' : 'application/zip'),
      buffer: Buffer.from(rawBytes),
      status: 'stored',
      actor: auth.actor,
    });

    const plan = file.name.toLowerCase().endsWith('.csv')
      ? buildCsvImportPlan(file.name, new TextDecoder().decode(rawBytes))
      : buildNotionImportPlan(extractNotionZipEntries(rawBytes));

    const uploadedFileIds = new Map<string, string>();
    for (const [attPath, att] of plan.attachments.entries()) {
      const record = await uploadFileBuffer({
        name: att.name,
        mime_type: att.mimeType,
        buffer: Buffer.from(att.bytes),
        page_id: rootParentId,
        actor: auth.actor,
      });
      uploadedFileIds.set(attPath, record.id);
    }

    const folderPageIds = new Map<string, string>();
    const ensureFolder = async (folderPath: string | null): Promise<string | null> => {
      if (!folderPath) return rootParentId;
      const normKey = normalizeNotionPathKey(folderPath);
      const existing = folderPageIds.get(normKey) ?? folderPageIds.get(folderPath);
      if (existing) return existing;

      const parentDir = folderPath.includes('/')
        ? folderPath.slice(0, folderPath.lastIndexOf('/'))
        : null;
      const parentId = await ensureFolder(parentDir);
      const folderName = stripNotionId(folderPath.split('/').pop() ?? 'Folder');
      const created = await createPage({
        title: folderName,
        parent_id: parentId,
        icon: '📁',
        actor: auth.actor,
      });
      folderPageIds.set(folderPath, created.id);
      if (normKey) folderPageIds.set(normKey, created.id);
      return created.id;
    };

    const rootPageIds: string[] = [];
    const importedPageIds = new Map<string, string>();
    const createdPages: Array<{ id: string; blocks: ParsedBlockInput[] }> = [];
    const createdDatabases: Array<{
      dbPageId: string;
      items: typeof plan.databases[number]['items'];
    }> = [];
    let pagesCreated = 0;
    let blocksCreated = 0;
    let databasesCreated = 0;

    for (const p of plan.pages) {
      const parentId = await ensureFolder(p.parentPath);
      const created = await createPage({
        title: p.title,
        parent_id: parentId,
        actor: auth.actor,
      });
      pagesCreated++;
      if (parentId === rootParentId) rootPageIds.push(created.id);

      importedPageIds.set(p.id, created.id);
      createdPages.push({ id: created.id, blocks: p.blocks });

      const folderKey = p.path.replace(/\.md$/i, '');
      folderPageIds.set(folderKey, created.id);
      const normKey = normalizeNotionPathKey(p.path);
      if (normKey) folderPageIds.set(normKey, created.id);
    }

    for (const db of plan.databases) {
      const parentId = await ensureFolder(db.parentPath);
      const dbPage = await createPage({
        title: db.title,
        parent_id: parentId,
        icon: '⊞',
        is_database: true,
        database_schema: db.schema,
        actor: auth.actor,
      });
      databasesCreated++;
      pagesCreated++;
      if (parentId === rootParentId) rootPageIds.push(dbPage.id);

      importedPageIds.set(db.id, dbPage.id);
      const dbNormKey = normalizeNotionPathKey(db.id);
      if (dbNormKey) folderPageIds.set(dbNormKey, dbPage.id);

      await createDatabaseView(dbPage.id, { name: 'Table', view_type: 'table' });
      await createDatabaseView(dbPage.id, {
        name: 'Board',
        view_type: 'board',
        config: { group_by: db.schema.properties.find((pr) => pr.type === 'status')?.id ?? null },
      });

      createdDatabases.push({ dbPageId: dbPage.id, items: db.items });
    }

    for (const cp of createdPages) {
      const resolved = resolveBlocks(cp.blocks, uploadedFileIds, importedPageIds);
      if (resolved.length > 0) {
        const added = await addBlocks(cp.id, resolved, auth.actor);
        blocksCreated += added.length;
      }
    }

    for (const cdb of createdDatabases) {
      for (const item of cdb.items) {
        const resolved = resolveBlocks(item.blocks, uploadedFileIds, importedPageIds);
        const createdItem = await createDatabaseItem(cdb.dbPageId, {
          title: item.title,
          properties: item.properties,
          blocks: resolved,
          actor: auth.actor,
        });
        pagesCreated++;
        blocksCreated += createdItem.blocks.length;
      }
    }

    await updateImportArchiveStatus(savedArchive.id, {
      status: 'imported',
      summary: { databasesCreated, pagesCreated, blocksCreated, filesUploaded: uploadedFileIds.size },
    }).catch(() => undefined);

    return Response.json(
      {
        archiveId: savedArchive.id,
        databasesCreated,
        pagesCreated,
        blocksCreated,
        filesUploaded: uploadedFileIds.size,
        rootPageIds,
      },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err);
  }
}
