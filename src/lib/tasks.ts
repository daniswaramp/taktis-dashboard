import {
  HttpError,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
  type WorkspaceTask,
} from './types';
import { assertNoDbError, resolveDb, type WorkspaceClient } from './workspace';

const STATUS_SET: ReadonlySet<string> = new Set(TASK_STATUSES);
const PRIORITY_SET: ReadonlySet<string> = new Set(TASK_PRIORITIES);

function normalizeDateInput(val: unknown, field: string): string | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val !== 'string') {
    throw new HttpError(400, `${field} must be a date string (YYYY-MM-DD) or null`, 'VALIDATION_ERROR');
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  const isoDay = /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : null;
  if (isoDay && !Number.isNaN(Date.parse(isoDay))) return isoDay;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    throw new HttpError(400, `${field} must be a valid date`, 'VALIDATION_ERROR');
  }
  return new Date(parsed).toISOString().slice(0, 10);
}

function normalizeTags(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'tags must be an array of strings', 'VALIDATION_ERROR');
  }
  return Array.from(
    new Set(
      raw
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter((t) => t.length > 0)
    )
  );
}

function normalizeTaskRow(row: WorkspaceTask): WorkspaceTask {
  return {
    ...row,
    description: typeof row.description === 'string' ? row.description : '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    start_date: row.start_date ? String(row.start_date).slice(0, 10) : null,
    due_date: row.due_date ? String(row.due_date).slice(0, 10) : null,
  };
}

export interface ListTasksFilter {
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_email?: string;
  q?: string;
}

export async function listTasks(
  filter: ListTasksFilter = {},
  db?: WorkspaceClient
): Promise<WorkspaceTask[]> {
  const client = resolveDb(db);
  const { data, error } = await client
    .from('workspace_tasks')
    .select('*')
    .order('position', { ascending: true });

  assertNoDbError(error, 'Failed to list tasks');
  let tasks = ((data ?? []) as WorkspaceTask[]).map(normalizeTaskRow);

  if (filter.status) {
    tasks = tasks.filter((t) => t.status === filter.status);
  }
  if (filter.priority) {
    tasks = tasks.filter((t) => t.priority === filter.priority);
  }
  if (filter.assignee_email) {
    const target = filter.assignee_email.trim().toLowerCase();
    tasks = tasks.filter((t) => (t.assignee_email ?? '').toLowerCase() === target);
  }
  if (filter.q && filter.q.trim()) {
    const q = filter.q.trim().toLowerCase();
    tasks = tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  }

  return tasks;
}

export async function createTask(
  input: {
    title: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    assignee_email?: string | null;
    start_date?: string | null;
    due_date?: string | null;
    position?: number;
    tags?: string[];
    linked_page_id?: string | null;
    actor: string;
  },
  db?: WorkspaceClient
): Promise<WorkspaceTask> {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    throw new HttpError(400, 'Task title is required', 'VALIDATION_ERROR');
  }
  const status = input.status ?? 'todo';
  if (!STATUS_SET.has(status)) {
    throw new HttpError(400, `Invalid task status "${status}"`, 'VALIDATION_ERROR');
  }
  const priority = input.priority ?? 'medium';
  if (!PRIORITY_SET.has(priority)) {
    throw new HttpError(400, `Invalid task priority "${priority}"`, 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
  let position = input.position;
  if (position === undefined) {
    const existing = await listTasks({ status }, client);
    position = existing.length > 0 ? Math.max(...existing.map((t) => t.position)) + 1 : 0;
  } else if (typeof position !== 'number' || !Number.isFinite(position)) {
    throw new HttpError(400, 'position must be a finite number', 'VALIDATION_ERROR');
  }

  const row = {
    title,
    description: typeof input.description === 'string' ? input.description : '',
    status,
    priority,
    assignee_email:
      typeof input.assignee_email === 'string' && input.assignee_email.trim()
        ? input.assignee_email.trim().toLowerCase()
        : null,
    start_date: normalizeDateInput(input.start_date, 'start_date'),
    due_date: normalizeDateInput(input.due_date, 'due_date'),
    position,
    tags: normalizeTags(input.tags),
    linked_page_id:
      typeof input.linked_page_id === 'string' && input.linked_page_id.trim()
        ? input.linked_page_id.trim()
        : null,
    created_by: input.actor,
    updated_by: input.actor,
  };

  const { data, error } = await client.from('workspace_tasks').insert(row).select('*').single();
  assertNoDbError(error, 'Failed to create task');
  return normalizeTaskRow(data as WorkspaceTask);
}

export async function updateTask(
  taskId: string,
  patch: {
    title?: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    assignee_email?: string | null;
    start_date?: string | null;
    due_date?: string | null;
    position?: number;
    tags?: string[];
    linked_page_id?: string | null;
    actor: string;
  },
  db?: WorkspaceClient
): Promise<WorkspaceTask> {
  const client = resolveDb(db);
  const { data: existing, error: fetchError } = await client
    .from('workspace_tasks')
    .select('*')
    .eq('id', taskId)
    .maybeSingle();

  assertNoDbError(fetchError, 'Failed to load task');
  if (!existing) {
    throw new HttpError(404, 'Task not found', 'NOT_FOUND');
  }

  const updates: Record<string, unknown> = { updated_by: patch.actor };

  if (patch.title !== undefined) {
    const t = typeof patch.title === 'string' ? patch.title.trim() : '';
    if (!t) throw new HttpError(400, 'Task title cannot be empty', 'VALIDATION_ERROR');
    updates.title = t;
  }
  if (patch.description !== undefined) {
    updates.description = typeof patch.description === 'string' ? patch.description : '';
  }
  if (patch.status !== undefined) {
    if (!STATUS_SET.has(patch.status)) {
      throw new HttpError(400, `Invalid task status "${patch.status}"`, 'VALIDATION_ERROR');
    }
    updates.status = patch.status;
  }
  if (patch.priority !== undefined) {
    if (!PRIORITY_SET.has(patch.priority)) {
      throw new HttpError(400, `Invalid task priority "${patch.priority}"`, 'VALIDATION_ERROR');
    }
    updates.priority = patch.priority;
  }
  if (patch.assignee_email !== undefined) {
    updates.assignee_email =
      typeof patch.assignee_email === 'string' && patch.assignee_email.trim()
        ? patch.assignee_email.trim().toLowerCase()
        : null;
  }
  if (patch.start_date !== undefined) {
    updates.start_date = normalizeDateInput(patch.start_date, 'start_date');
  }
  if (patch.due_date !== undefined) {
    updates.due_date = normalizeDateInput(patch.due_date, 'due_date');
  }
  if (patch.position !== undefined) {
    if (typeof patch.position !== 'number' || !Number.isFinite(patch.position)) {
      throw new HttpError(400, 'position must be a finite number', 'VALIDATION_ERROR');
    }
    updates.position = patch.position;
  }
  if (patch.tags !== undefined) {
    updates.tags = normalizeTags(patch.tags);
  }
  if (patch.linked_page_id !== undefined) {
    updates.linked_page_id =
      typeof patch.linked_page_id === 'string' && patch.linked_page_id.trim()
        ? patch.linked_page_id.trim()
        : null;
  }

  const { data, error } = await client
    .from('workspace_tasks')
    .update(updates)
    .eq('id', taskId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update task');
  return normalizeTaskRow(data as WorkspaceTask);
}

export async function deleteTask(taskId: string, db?: WorkspaceClient): Promise<void> {
  const client = resolveDb(db);
  const { data: existing, error: fetchError } = await client
    .from('workspace_tasks')
    .select('id')
    .eq('id', taskId)
    .maybeSingle();

  assertNoDbError(fetchError, 'Failed to load task');
  if (!existing) {
    throw new HttpError(404, 'Task not found', 'NOT_FOUND');
  }

  const { error } = await client.from('workspace_tasks').delete().eq('id', taskId);
  assertNoDbError(error, 'Failed to delete task');
}
