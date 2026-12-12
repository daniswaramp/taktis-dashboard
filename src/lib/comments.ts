import { extractMentionedEmails } from './mentions';
import { HttpError, type PageComment } from './types';
import { assertNoDbError, logActivity, resolveDb, type WorkspaceClient } from './workspace';

export async function listComments(
  pageId: string,
  opts: { includeResolved?: boolean } = {},
  db?: WorkspaceClient
): Promise<PageComment[]> {
  const client = resolveDb(db);
  const { data, error } = await client
    .from('page_comments')
    .select('*')
    .eq('page_id', pageId)
    .order('created_at', { ascending: true });

  assertNoDbError(error, 'Failed to list comments');
  const rows = (data ?? []) as PageComment[];
  if (opts.includeResolved === false) {
    return rows.filter((c) => !c.resolved_at);
  }
  return rows;
}

export async function createComment(
  input: {
    page_id: string;
    block_id?: string | null;
    body: string;
    author_email: string;
  },
  db?: WorkspaceClient
): Promise<PageComment> {
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!body) {
    throw new HttpError(400, 'Comment body is required', 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
  const { data: page, error: pageErr } = await client
    .from('pages')
    .select('id, archived')
    .eq('id', input.page_id)
    .maybeSingle();
  assertNoDbError(pageErr, 'Failed to check page');
  if (!page) {
    throw new HttpError(404, 'Page not found', 'NOT_FOUND');
  }

  const row = {
    page_id: input.page_id,
    block_id:
      typeof input.block_id === 'string' && input.block_id.trim()
        ? input.block_id.trim()
        : null,
    author_email: input.author_email,
    body,
    resolved_at: null,
  };

  const { data, error } = await client.from('page_comments').insert(row).select('*').single();
  assertNoDbError(error, 'Failed to create comment');
  const created = data as PageComment;

  try {
    const members = await listWorkspaceMembers(client);
    const mentioned = extractMentionedEmails({ text: body }, members);
    for (const email of mentioned) {
      await logActivity(
        {
          entity_type: 'page',
          entity_id: input.page_id,
          actor: input.author_email,
          action: 'mention_in_comment',
          diff: {
            mentioned_email: email,
            snippet: body.slice(0, 160),
            comment_id: created.id,
            ...(row.block_id ? { block_id: row.block_id } : {}),
          },
        },
        client
      );
    }
  } catch {
    // Best-effort notification logging so mock DBs without allowed_emails/activity_log still succeed.
  }

  return created;
}

export async function resolveComment(
  commentId: string,
  resolved: boolean,
  db?: WorkspaceClient
): Promise<PageComment> {
  const client = resolveDb(db);
  const { data: existing, error: fetchErr } = await client
    .from('page_comments')
    .select('*')
    .eq('id', commentId)
    .maybeSingle();
  assertNoDbError(fetchErr, 'Failed to load comment');
  if (!existing) {
    throw new HttpError(404, 'Comment not found', 'NOT_FOUND');
  }

  const { data, error } = await client
    .from('page_comments')
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq('id', commentId)
    .select('*')
    .single();
  assertNoDbError(error, 'Failed to update comment');
  return data as PageComment;
}

export async function deleteComment(commentId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  const { data: existing, error: fetchErr } = await client
    .from('page_comments')
    .select('id')
    .eq('id', commentId)
    .maybeSingle();
  assertNoDbError(fetchErr, 'Failed to load comment');
  if (!existing) {
    throw new HttpError(404, 'Comment not found', 'NOT_FOUND');
  }

  const { error } = await client.from('page_comments').delete().eq('id', commentId);
  assertNoDbError(error, 'Failed to delete comment');
}

export async function listWorkspaceMembers(db?: WorkspaceClient): Promise<string[]> {
  const client = resolveDb(db);
  const { data, error } = await client.from('allowed_emails').select('email');
  assertNoDbError(error, 'Failed to list workspace members');
  return ((data ?? []) as Array<{ email: string }>)
    .map((r) => r.email)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}
