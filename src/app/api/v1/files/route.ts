import { jsonError, requireAuth } from '@/lib/auth';
import {
  finalizeUploadedFile,
  listFiles,
  uploadFileBuffer,
} from '@/lib/files';
import {
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalString,
  readJsonObject,
  requiredFiniteNonNegativeNumber,
  requiredNonEmptyString,
} from '@/lib/http';
import { HttpError } from '@/lib/types';

function readOptionalFormString(formData: FormData, key: string): string | null | undefined {
  const value = formData.get(key);
  if (value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `Form field "${key}" must be a string`, 'VALIDATION_ERROR');
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const pageIdParam = new URL(req.url).searchParams.get('page_id');
    const pageId = pageIdParam && pageIdParam.trim() !== '' ? pageIdParam.trim() : undefined;

    const files = await listFiles({ page_id: pageId });
    return Response.json({ files });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch {
        throw new HttpError(400, 'Invalid multipart form data', 'VALIDATION_ERROR');
      }

      const fileEntry = formData.get('file');
      if (!(fileEntry instanceof File)) {
        throw new HttpError(
          400,
          'Multipart field "file" is required and must be a File',
          'VALIDATION_ERROR'
        );
      }

      const pageId = readOptionalFormString(formData, 'page_id');
      const blockId = readOptionalFormString(formData, 'block_id');
      const buffer = Buffer.from(await fileEntry.arrayBuffer());

      const file = await uploadFileBuffer({
        name: fileEntry.name,
        mime_type: fileEntry.type || undefined,
        buffer,
        page_id: pageId,
        block_id: blockId,
        actor: auth.actor,
      });

      return Response.json({ file }, { status: 201 });
    }

    const body = await readJsonObject(req);
    const mimeType = optionalString(body, 'mime_type');
    const pageId = normalizeNullableId(optionalNullableString(body, 'page_id'));
    const blockId = normalizeNullableId(optionalNullableString(body, 'block_id'));
    const finalize = optionalBoolean(body, 'finalize');

    if (finalize === true) {
      const storagePath = requiredNonEmptyString(body, 'storage_path');
      const name = requiredNonEmptyString(body, 'name');
      const sizeBytes = requiredFiniteNonNegativeNumber(body, 'size_bytes');

      const file = await finalizeUploadedFile({
        storage_path: storagePath,
        name,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        page_id: pageId,
        block_id: blockId,
        actor: auth.actor,
      });

      return Response.json({ file }, { status: 201 });
    }

    const name = requiredNonEmptyString(body, 'name');
    if (typeof body.text_content !== 'string') {
      throw new HttpError(400, 'Field "text_content" must be a string', 'VALIDATION_ERROR');
    }

    const file = await uploadFileBuffer({
      name,
      mime_type: mimeType ?? 'text/plain',
      buffer: Buffer.from(body.text_content, 'utf8'),
      page_id: pageId,
      block_id: blockId,
      actor: auth.actor,
    });

    return Response.json({ file }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
