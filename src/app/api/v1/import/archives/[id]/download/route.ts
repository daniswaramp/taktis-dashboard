import { jsonError, requireAuth } from '@/lib/auth';
import { downloadImportArchiveBuffer } from '@/lib/import-archives';
import { sanitizeFilename } from '@/lib/types';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const { archive, buffer } = await downloadImportArchiveBuffer(id);
    const safeName = sanitizeFilename(archive.file_name).replace(/"/g, '');
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': archive.mime_type || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'Content-Length': String(buffer.byteLength),
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
