import { jsonError, requireAuth } from '@/lib/auth';
import {
  optionalNullableString,
  optionalNumber,
  optionalString,
  readJsonObject,
} from '@/lib/http';
import { deleteTask, updateTask } from '@/lib/tasks';
import type { TaskPriority, TaskStatus } from '@/lib/types';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: Request, context: RouteContext): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await readJsonObject(req);

    const task = await updateTask(id, {
      title: optionalString(body, 'title'),
      description: optionalString(body, 'description'),
      status: optionalString(body, 'status') as TaskStatus | undefined,
      priority: optionalString(body, 'priority') as TaskPriority | undefined,
      assignee_email: optionalNullableString(body, 'assignee_email'),
      start_date: optionalNullableString(body, 'start_date'),
      due_date: optionalNullableString(body, 'due_date'),
      position: optionalNumber(body, 'position'),
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
      linked_page_id: optionalNullableString(body, 'linked_page_id'),
      actor: auth.actor,
    });
    return Response.json({ task });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    await deleteTask(id);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
