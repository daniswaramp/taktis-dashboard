import { jsonError, requireAuth } from '@/lib/auth';
import { readJsonObject, requiredNonEmptyString } from '@/lib/http';
import {
  createImportArchiveUploadUrl,
  finalizeImportArchive,
  listImportArchives,
} from '@/lib/import-archives';
import { HttpError } from '@/lib/types';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const archives = await listImportArchives();
    return Response.json({ archives });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const body = await readJsonObject(req);

    if (body.action === 'upload-url') {
      const fileName = requiredNonEmptyString(body, 'file_name');
      const result = await createImportArchiveUploadUrl(fileName);
      return Response.json(result);
    }

    if (body.finalize === true) {
      const fileName = requiredNonEmptyString(body, 'file_name');
      const storagePath = requiredNonEmptyString(body, 'storage_path');
      const mimeType = typeof body.mime_type === 'string' ? body.mime_type : undefined;
      const sizeBytes = typeof body.size_bytes === 'number' ? body.size_bytes : 0;

      const archive = await finalizeImportArchive({
        file_name: fileName,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        storage_path: storagePath,
        actor: auth.actor,
      });
      return Response.json({ archive }, { status: 201 });
    }

    throw new HttpError(400, 'Unsupported archive operation', 'VALIDATION_ERROR');
  } catch (err) {
    return jsonError(err);
  }
}
