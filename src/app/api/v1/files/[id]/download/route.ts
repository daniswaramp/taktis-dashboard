import { jsonError, requireAuth } from '@/lib/auth';
import { downloadFileBuffer } from '@/lib/files';
import { sanitizeFilename } from '@/lib/types';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const { meta, buffer } = await downloadFileBuffer(id);

    const safeDownloadName = sanitizeFilename(meta.name).replace(/"/g, '');
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': meta.mime_type || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${safeDownloadName}"`,
        'Content-Length': String(buffer.byteLength),
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
