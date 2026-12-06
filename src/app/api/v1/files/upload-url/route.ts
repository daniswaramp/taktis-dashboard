import { jsonError, requireAuth } from '@/lib/auth';
import { createSignedUploadUrl } from '@/lib/files';
import {
  normalizeNullableId,
  optionalNullableString,
  optionalString,
  readJsonObject,
  requiredNonEmptyString,
} from '@/lib/http';

export async function POST(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const body = await readJsonObject(req);

    const name = requiredNonEmptyString(body, 'name');
    const mimeType = optionalString(body, 'mime_type');
    const pageId = normalizeNullableId(optionalNullableString(body, 'page_id'));

    const result = await createSignedUploadUrl({
      name,
      mime_type: mimeType,
      page_id: pageId,
    });

    return Response.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
