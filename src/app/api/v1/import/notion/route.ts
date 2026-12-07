import { jsonError, requireAuth } from '@/lib/auth';
import { uploadFileBuffer } from '@/lib/files';
import {
  buildNotionImportPlan,
  extractNotionZipEntries,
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
  uploadedFileIds: Map<string, string>
): Array<{ type: BlockType; content: Record<string, unknown> }> {
  return blocks.map((b) => {
    if (b.type === 'file' && typeof b.content._import_path === 'string') {
      const fileId = uploadedFileIds.get(b.content._import_path) ?? null;
      return { type: 'file', content: { file_id: fileId } };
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

    const zipBytes = new Uint8Array(await file.arrayBuffer());
    const entries = extractNotionZipEntries(zipBytes);
    const plan = buildNotionImportPlan(entries);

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
      const existing = folderPageIds.get(folderPath);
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
      return created.id;
    };

    const rootPageIds: string[] = [];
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

      const resolved = resolveBlocks(p.blocks, uploadedFileIds);
      if (resolved.length > 0) {
        const added = await addBlocks(created.id, resolved, auth.actor);
        blocksCreated += added.length;
      }

      const folderKey = p.path.replace(/\.md$/i, '');
      folderPageIds.set(folderKey, created.id);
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

      await createDatabaseView(dbPage.id, { name: 'Table', view_type: 'table' });
      await createDatabaseView(dbPage.id, {
        name: 'Board',
        view_type: 'board',
        config: { group_by: db.schema.properties.find((pr) => pr.type === 'status')?.id ?? null },
      });

      for (const item of db.items) {
        const resolved = resolveBlocks(item.blocks, uploadedFileIds);
        const createdItem = await createDatabaseItem(dbPage.id, {
          title: item.title,
          properties: item.properties,
          blocks: resolved,
          actor: auth.actor,
        });
        pagesCreated++;
        blocksCreated += createdItem.blocks.length;
      }
    }

    return Response.json(
      {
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
