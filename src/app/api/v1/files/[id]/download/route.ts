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

    const url = new URL(req.url);
    const inline = url.searchParams.get('inline') === '1';
    const safeDownloadName = sanitizeFilename(meta.name).replace(/"/g, '');
    const contentType = meta.mime_type || 'application/octet-stream';

    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeDownloadName}"`,
      'Content-Length': String(buffer.byteLength),
      'X-Content-Type-Options': 'nosniff',
    };

    if (inline && (contentType.includes('svg') || contentType.includes('html'))) {
      headers['Content-Security-Policy'] = 'sandbox allow-scripts';
    }

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers,
    });
  } catch (err) {
    return jsonError(err);
  }
}
