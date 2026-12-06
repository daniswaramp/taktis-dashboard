import { jsonError, requireAuth } from '@/lib/auth';
import { deleteFile, downloadFileBuffer, editFile, getFileMeta } from '@/lib/files';
import { optionalString, readJsonObject } from '@/lib/http';
import { HttpError, isTextEditableFile } from '@/lib/types';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const includeText = new URL(req.url).searchParams.get('include_text') === 'true';

    const meta = await getFileMeta(id);
    if (includeText && isTextEditableFile(meta.name, meta.mime_type)) {
      const { buffer } = await downloadFileBuffer(id);
      return Response.json({
        file: meta,
        text_content: buffer.toString('utf8'),
      });
    }

    return Response.json({ file: meta });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch {
        throw new HttpError(400, 'Invalid multipart form data', 'VALIDATION_ERROR');
      }

      const fileEntry = formData.get('file');
      const nameEntry = formData.get('name');
      const mimeEntry = formData.get('mime_type');

      let name: string | undefined;
      if (nameEntry !== null) {
        if (typeof nameEntry !== 'string') {
          throw new HttpError(400, 'Form field "name" must be a string', 'VALIDATION_ERROR');
        }
        if (nameEntry.trim() !== '') {
          name = nameEntry;
        }
      }

      let mimeType: string | undefined;
      if (mimeEntry !== null) {
        if (typeof mimeEntry !== 'string') {
          throw new HttpError(400, 'Form field "mime_type" must be a string', 'VALIDATION_ERROR');
        }
        if (mimeEntry.trim() !== '') {
          mimeType = mimeEntry;
        }
      }

      let buffer: Buffer | undefined;
      if (fileEntry !== null) {
        if (!(fileEntry instanceof File)) {
          throw new HttpError(400, 'Form field "file" must be a File', 'VALIDATION_ERROR');
        }
        buffer = Buffer.from(await fileEntry.arrayBuffer());
        if (!mimeType && fileEntry.type) {
          mimeType = fileEntry.type;
        }
      }

      const file = await editFile(id, { name, buffer, mime_type: mimeType });
      return Response.json({ file });
    }

    const body = await readJsonObject(req);
    const name = optionalString(body, 'name');
    const textContent = optionalString(body, 'text_content');
    const mimeType = optionalString(body, 'mime_type');

    const file = await editFile(id, {
      name,
      text_content: textContent,
      mime_type: mimeType,
    });

    return Response.json({ file });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deleteFile(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
