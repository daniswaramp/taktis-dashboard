import { jsonError, requireAuth } from '@/lib/auth';
import {
  optionalNullableString,
  optionalNumber,
  optionalString,
  readJsonObject,
  requiredNonEmptyString,
} from '@/lib/http';
import { createTask, listTasks } from '@/lib/tasks';
import type { TaskPriority, TaskStatus } from '@/lib/types';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') as TaskStatus | null;
    const priority = searchParams.get('priority') as TaskPriority | null;
    const assignee = searchParams.get('assignee_email');
    const q = searchParams.get('q');

    const tasks = await listTasks({
      status: status ?? undefined,
      priority: priority ?? undefined,
      assignee_email: assignee ?? undefined,
      q: q ?? undefined,
    });
    return Response.json({ tasks });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = await requireAuth(req);
    const body = await readJsonObject(req);
    const title = requiredNonEmptyString(body, 'title');
    const description = optionalString(body, 'description');
    const status = optionalString(body, 'status') as TaskStatus | undefined;
    const priority = optionalString(body, 'priority') as TaskPriority | undefined;
    const assigneeEmail = optionalNullableString(body, 'assignee_email');
    const startDate = optionalNullableString(body, 'start_date');
    const dueDate = optionalNullableString(body, 'due_date');
    const position = optionalNumber(body, 'position');
    const linkedPageId = optionalNullableString(body, 'linked_page_id');
    const tags = Array.isArray(body.tags) ? (body.tags as string[]) : undefined;

    const task = await createTask({
      title,
      description,
      status,
      priority,
      assignee_email: assigneeEmail,
      start_date: startDate,
      due_date: dueDate,
      position,
      tags,
      linked_page_id: linkedPageId,
      actor: auth.actor,
    });
    return Response.json({ task }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
