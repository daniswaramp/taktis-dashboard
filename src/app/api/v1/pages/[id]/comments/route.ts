import { jsonError, requireAuth } from '@/lib/auth';
import { createComment, listComments } from '@/lib/comments';
import { optionalNullableString, readJsonObject, requiredNonEmptyString } from '@/lib/http';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const includeResolved = new URL(req.url).searchParams.get('include_resolved') !== 'false';
    const comments = await listComments(id, { includeResolved });
    return Response.json({ comments });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const commentBody = requiredNonEmptyString(body, 'body');
    const blockId = optionalNullableString(body, 'block_id');

    const comment = await createComment({
      page_id: id,
      block_id: blockId,
      body: commentBody,
      author_email: auth.actor,
    });
    return Response.json({ comment }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
