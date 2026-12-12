'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  Flag,
  Kanban,
  Plus,
  Search,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type Page,
  type TaskPriority,
  type TaskStatus,
  type WorkspaceTask,
} from '@/lib/types';
import { PageIcon } from '../PageIconPicker';

export interface TasksViewProps {
  tasks: WorkspaceTask[];
  pages: Page[];
  members: string[];
  loading?: boolean;
  onCreateTask: (input: Partial<WorkspaceTask> & { title: string }) => Promise<WorkspaceTask | void>;
  onUpdateTask: (taskId: string, patch: Partial<WorkspaceTask>) => Promise<WorkspaceTask | void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onOpenPage: (pageId: string) => void;
}

type ViewMode = 'board' | 'calendar' | 'split';
type CalendarMode = 'month' | 'week';

const STATUS_META: Record<TaskStatus, { label: string; badgeClass: string }> = {
  todo: { label: 'To Do', badgeClass: 'bg-ann-gray-bg text-ann-gray' },
  in_progress: { label: 'In Progress', badgeClass: 'bg-ann-blue-bg text-ann-blue' },
  review: { label: 'Review', badgeClass: 'bg-ann-yellow-bg text-ann-yellow' },
  done: { label: 'Done', badgeClass: 'bg-ann-green-bg text-ann-green' },
};

const PRIORITY_META: Record<TaskPriority, { label: string; badgeClass: string; dotClass: string }> = {
  low: { label: 'Low', badgeClass: 'bg-ann-gray-bg text-ann-gray', dotClass: 'bg-ann-gray' },
  medium: { label: 'Medium', badgeClass: 'bg-ann-blue-bg text-ann-blue', dotClass: 'bg-ann-blue' },
  high: { label: 'High', badgeClass: 'bg-ann-orange-bg text-ann-orange', dotClass: 'bg-ann-orange' },
  urgent: { label: 'Urgent', badgeClass: 'bg-danger-subtle text-danger-fg', dotClass: 'bg-danger' },
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, delta: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + delta);
  return copy;
}

function startOfWeekMon(date: Date): Date {
  const mondayOffset = (date.getDay() + 6) % 7;
  return addDays(date, -mondayOffset);
}

function formatShortDate(dateStr: string): string {
  const isoDay = dateStr.slice(0, 10);
  const parsed = new Date(`${isoDay}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDay;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function isTaskOverdue(task: WorkspaceTask, todayKey: string): boolean {
  if (!task.due_date || task.status === 'done') return false;
  return task.due_date.slice(0, 10) < todayKey;
}

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  );
}

interface DraftTaskForm {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_email: string;
  start_date: string;
  due_date: string;
  tagsText: string;
  linked_page_id: string;
}

function formFromTask(task: WorkspaceTask): DraftTaskForm {
  return {
    title: task.title,
    description: task.description ?? '',
    status: task.status,
    priority: task.priority,
    assignee_email: task.assignee_email ?? '',
    start_date: task.start_date ? task.start_date.slice(0, 10) : '',
    due_date: task.due_date ? task.due_date.slice(0, 10) : '',
    tagsText: (task.tags ?? []).join(', '),
    linked_page_id: task.linked_page_id ?? '',
  };
}

function emptyDraftForm(overrides?: Partial<DraftTaskForm>): DraftTaskForm {
  return {
    title: '',
    description: '',
    status: 'todo',
    priority: 'medium',
    assignee_email: '',
    start_date: '',
    due_date: '',
    tagsText: '',
    linked_page_id: '',
    ...overrides,
  };
}

export function TasksView({
  tasks,
  pages,
  members,
  loading = false,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onOpenPage,
}: TasksViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('board');
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('month');
  const [calendarCursor, setCalendarCursor] = useState<Date>(() => new Date());

  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('');

  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [inlineDrafts, setInlineDrafts] = useState<Record<TaskStatus, string>>({
    todo: '',
    in_progress: '',
    review: '',
    done: '',
  });
  const [inlineBusy, setInlineBusy] = useState<TaskStatus | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit'>('create');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [form, setForm] = useState<DraftTaskForm>(() => emptyDraftForm());
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const drawerRef = useRef<HTMLElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = toDateKey(new Date());

  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const livePages = useMemo(
    () =>
      pages
        .filter((p) => !p.archived && !p.is_template)
        .sort((a, b) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled')),
    [pages],
  );

  const assigneeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      if (m.trim()) set.add(m.trim().toLowerCase());
    }
    for (const t of tasks) {
      if (t.assignee_email?.trim()) set.add(t.assignee_email.trim().toLowerCase());
    }
    return Array.from(set).sort();
  }, [members, tasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (priorityFilter && task.priority !== priorityFilter) return false;
      if (assigneeFilter === '__unassigned__') {
        if (task.assignee_email) return false;
      } else if (assigneeFilter) {
        if ((task.assignee_email ?? '').toLowerCase() !== assigneeFilter.toLowerCase()) return false;
      }
      if (q) {
        const linkedTitle = task.linked_page_id ? (pagesById.get(task.linked_page_id)?.title ?? '') : '';
        const matches =
          task.title.toLowerCase().includes(q) ||
          (task.description ?? '').toLowerCase().includes(q) ||
          (task.tags ?? []).some((tag) => tag.toLowerCase().includes(q)) ||
          linkedTitle.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [tasks, search, priorityFilter, assigneeFilter, pagesById]);

  const tasksByStatus = useMemo(() => {
    const grouped: Record<TaskStatus, WorkspaceTask[]> = {
      todo: [],
      in_progress: [],
      review: [],
      done: [],
    };
    for (const task of filteredTasks) {
      grouped[task.status]?.push(task);
    }
    for (const status of TASK_STATUSES) {
      grouped[status].sort((a, b) => a.position - b.position);
    }
    return grouped;
  }, [filteredTasks]);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null),
    [tasks, selectedTaskId],
  );

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    if (drawerOpen) {
      const timer = setTimeout(() => titleInputRef.current?.focus(), 20);
      return () => clearTimeout(timer);
    }
  }, [drawerOpen, selectedTaskId, drawerMode]);

  const openCreateDrawer = (overrides?: Partial<DraftTaskForm>) => {
    setDrawerMode('create');
    setSelectedTaskId(null);
    setForm(emptyDraftForm(overrides));
    setDrawerError(null);
    setConfirmDelete(false);
    setDrawerOpen(true);
  };

  const openEditDrawer = (task: WorkspaceTask) => {
    setDrawerMode('edit');
    setSelectedTaskId(task.id);
    setForm(formFromTask(task));
    setDrawerError(null);
    setConfirmDelete(false);
    setDrawerOpen(true);
  };

  const handleInlineAdd = async (status: TaskStatus) => {
    const title = (inlineDrafts[status] ?? '').trim();
    if (!title || inlineBusy) return;
    setInlineBusy(status);
    try {
      await onCreateTask({ title, status });
      setInlineDrafts((prev) => ({ ...prev, [status]: '' }));
    } finally {
      setInlineBusy(null);
    }
  };

  const handleSubmitDrawer = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setDrawerError('Task title is required.');
      titleInputRef.current?.focus();
      return;
    }

    setSaving(true);
    setDrawerError(null);
    const payload = {
      title,
      description: form.description,
      status: form.status,
      priority: form.priority,
      assignee_email: form.assignee_email.trim() || null,
      start_date: form.start_date || null,
      due_date: form.due_date || null,
      tags: parseTagsInput(form.tagsText),
      linked_page_id: form.linked_page_id || null,
    };

    try {
      if (drawerMode === 'create') {
        await onCreateTask(payload);
      } else if (selectedTaskId) {
        await onUpdateTask(selectedTaskId, payload);
      }
      setDrawerOpen(false);
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Failed to save task');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedTaskId || saving) return;
    setSaving(true);
    setDrawerError(null);
    try {
      await onDeleteTask(selectedTaskId);
      setDrawerOpen(false);
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Failed to delete task');
    } finally {
      setSaving(false);
    }
  };

  // Calendar grid computation
  const calendarDays = useMemo(() => {
    if (calendarMode === 'week') {
      const start = startOfWeekMon(calendarCursor);
      return Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        return { date: d, dateKey: toDateKey(d), inCurrentMonth: true };
      });
    }

    const year = calendarCursor.getFullYear();
    const month = calendarCursor.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const lastOfMonth = new Date(year, month + 1, 0);
    const gridStart = startOfWeekMon(firstOfMonth);
    const endDayOffset = (lastOfMonth.getDay() + 6) % 7;
    const gridEnd = addDays(lastOfMonth, 6 - endDayOffset);

    const days: Array<{ date: Date; dateKey: string; inCurrentMonth: boolean }> = [];
    for (let cursor = gridStart; cursor <= gridEnd; cursor = addDays(cursor, 1)) {
      days.push({
        date: cursor,
        dateKey: toDateKey(cursor),
        inCurrentMonth: cursor.getMonth() === month,
      });
    }
    return days;
  }, [calendarCursor, calendarMode]);

  const calendarLabel = useMemo(() => {
    if (calendarMode === 'month') {
      return calendarCursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    const start = startOfWeekMon(calendarCursor);
    const end = addDays(start, 6);
    const startFmt = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endFmt = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return `${startFmt} – ${endFmt}`;
  }, [calendarCursor, calendarMode]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, WorkspaceTask[]>();
    for (const task of filteredTasks) {
      const dateStr = task.due_date ?? task.start_date;
      if (!dateStr) continue;
      const key = dateStr.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(task);
      map.set(key, list);
    }
    return map;
  }, [filteredTasks]);

  const stepCalendar = (dir: -1 | 1) => {
    setCalendarCursor((prev) =>
      calendarMode === 'month'
        ? new Date(prev.getFullYear(), prev.getMonth() + dir, 1)
        : addDays(prev, dir * 7),
    );
  };

  const renderBoard = (compact: boolean) => (
    <section aria-label="Kanban board" className="anim-view min-w-0">
      <div
        className={`grid grid-cols-1 gap-3 ${
          compact ? 'sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {TASK_STATUSES.map((status) => {
          const meta = STATUS_META[status];
          const colTasks = tasksByStatus[status];
          const isDragOver = dragOverStatus === status;
          return (
            <div
              key={status}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverStatus !== status) setDragOverStatus(status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverStatus(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || draggedTaskId;
                setDragOverStatus(null);
                setDraggedTaskId(null);
                if (!id) return;
                const dragged = tasks.find((t) => t.id === id);
                if (dragged && dragged.status !== status) {
                  void onUpdateTask(id, { status });
                }
              }}
              className={`flex min-h-[260px] flex-col rounded-xl border border-line bg-sidebar/60 p-2.5 transition-colors ${
                isDragOver ? 'ring-2 ring-accent/50 bg-accent/5' : ''
              }`}
            >
              <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                <span className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ${meta.badgeClass}`}>
                  {meta.label}
                </span>
                <span className="text-[12px] font-medium text-fg-tertiary">{colTasks.length}</span>
              </div>

              <div className="flex flex-1 flex-col gap-2">
                {colTasks.map((task) => {
                  const pMeta = PRIORITY_META[task.priority] ?? PRIORITY_META.medium;
                  const overdue = isTaskOverdue(task, todayKey);
                  const linkedPage = task.linked_page_id ? pagesById.get(task.linked_page_id) : undefined;
                  const isDragging = draggedTaskId === task.id;
                  return (
                    <div
                      key={task.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', task.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDraggedTaskId(task.id);
                      }}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDragOverStatus(null);
                      }}
                      onClick={() => openEditDrawer(task)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openEditDrawer(task);
                        }
                      }}
                      className={`n-card-wrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-lg ${
                        isDragging ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="n-card-surface rounded-lg p-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 text-[13.5px] font-medium text-fg">{task.title}</span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${pMeta.badgeClass}`}>
                            <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                            {pMeta.label}
                          </span>

                          {task.due_date && (
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                                overdue ? 'bg-danger-subtle text-danger-fg' : 'bg-hover text-fg-secondary'
                              }`}
                            >
                              <CalendarIcon className="h-2.5 w-2.5" aria-hidden="true" />
                              {overdue ? 'Overdue · ' : ''}
                              {formatShortDate(task.due_date)}
                            </span>
                          )}

                          {task.assignee_email && (
                            <span
                              title={task.assignee_email}
                              className="inline-flex max-w-[140px] items-center gap-1 rounded-full bg-hover px-2 py-0.5 text-fg-secondary"
                            >
                              <User className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{task.assignee_email}</span>
                            </span>
                          )}
                        </div>

                        {task.tags && task.tags.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {task.tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-0.5 rounded bg-hover px-1.5 py-0.5 text-[10.5px] text-fg-secondary"
                              >
                                <Tag className="h-2.5 w-2.5 text-fg-tertiary" aria-hidden="true" />
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {linkedPage && (
                          <div className="mt-2 border-t border-line pt-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPage(linkedPage.id);
                              }}
                              className="inline-flex max-w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-[11.5px] font-medium text-fg-secondary outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
                            >
                              <PageIcon icon={linkedPage.icon} isDatabase={linkedPage.is_database} size="xs" />
                              <span className="truncate">{linkedPage.title || 'Untitled'}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleInlineAdd(status);
                }}
                className="mt-2.5 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={inlineDrafts[status]}
                  onChange={(e) => setInlineDrafts((prev) => ({ ...prev, [status]: e.target.value }))}
                  placeholder="+ Add task"
                  aria-label={`Add task to ${meta.label}`}
                  disabled={inlineBusy === status}
                  className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-[12.5px] text-fg placeholder:text-fg-tertiary outline-none focus:border-line-strong focus:bg-surface"
                />
                {inlineDrafts[status].trim().length > 0 && (
                  <button
                    type="submit"
                    disabled={inlineBusy === status}
                    className="btn-press rounded-md bg-accent px-2 py-1 text-[11.5px] font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                  >
                    Add
                  </button>
                )}
              </form>
            </div>
          );
        })}
      </div>
    </section>
  );

  const renderCalendar = () => (
    <section aria-label="Task calendar" className="anim-view min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-semibold text-fg">{calendarLabel}</h2>
          <div className="inline-flex rounded-lg border border-line bg-sidebar p-0.5 text-[12px]">
            {(['month', 'week'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCalendarMode(mode)}
                aria-pressed={calendarMode === mode}
                className={`rounded-md px-2.5 py-1 font-medium capitalize transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  calendarMode === mode ? 'bg-surface text-fg shadow-sm' : 'text-fg-secondary hover:text-fg'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepCalendar(-1)}
            aria-label={calendarMode === 'month' ? 'Previous month' : 'Previous week'}
            className="btn-press rounded-md border border-line bg-surface p-1.5 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setCalendarCursor(new Date())}
            className="btn-press rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => stepCalendar(1)}
            aria-label={calendarMode === 'month' ? 'Next month' : 'Next week'}
            className="btn-press rounded-md border border-line bg-surface p-1.5 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="grid grid-cols-7 border-b border-line bg-sidebar/70">
          {WEEKDAYS.map((dayName) => (
            <div
              key={dayName}
              className="border-r border-line px-2.5 py-1.5 text-[11.5px] font-semibold text-fg-secondary last:border-r-0"
            >
              {dayName}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {calendarDays.map(({ date, dateKey, inCurrentMonth }) => {
            const dayTasks = tasksByDate.get(dateKey) ?? [];
            const isToday = dateKey === todayKey;
            const dayNum = date.getDate();
            return (
              <div
                key={dateKey}
                className={`group relative flex flex-col border-b border-r border-line p-1.5 last:border-r-0 [&:nth-child(7n)]:border-r-0 ${
                  calendarMode === 'week' ? 'min-h-[220px]' : 'min-h-[104px]'
                } ${inCurrentMonth ? 'bg-surface' : 'bg-sidebar/40'}`}
              >
                <div className="mb-1 flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11.5px] font-medium ${
                      isToday
                        ? 'bg-accent text-on-accent'
                        : inCurrentMonth
                        ? 'text-fg-secondary'
                        : 'text-fg-tertiary'
                    }`}
                  >
                    {dayNum}
                  </span>
                  <button
                    type="button"
                    onClick={() => openCreateDrawer({ due_date: dateKey })}
                    aria-label={`Add task on ${dateKey}`}
                    title={`Add task on ${dateKey}`}
                    className="btn-press flex h-5 w-5 items-center justify-center rounded text-fg-secondary opacity-0 transition-opacity hover:bg-hover hover:text-fg focus:opacity-100 focus-visible:ring-2 focus-visible:ring-accent/50 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-col gap-1">
                  {dayTasks.map((task) => {
                    const pMeta = PRIORITY_META[task.priority] ?? PRIORITY_META.medium;
                    const overdue = isTaskOverdue(task, todayKey);
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => openEditDrawer(task)}
                        title={task.title}
                        className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                          overdue
                            ? 'bg-danger-subtle text-danger-fg hover:bg-danger/20'
                            : `${STATUS_META[task.status].badgeClass} hover:opacity-90`
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${pMeta.dotClass}`} aria-hidden="true" />
                        <span className="truncate">{task.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 pb-16 pt-6 sm:px-8">
      {/* Header */}
      <header className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-fg">Tasks</h1>
          <p className="mt-0.5 text-[13px] text-fg-secondary">
            Workspace-wide Kanban &amp; Calendar (independent of pages)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View mode switcher */}
          <div
            role="group"
            aria-label="Task view mode"
            className="inline-flex rounded-lg border border-line bg-sidebar p-0.5 text-[12.5px]"
          >
            {(
              [
                { id: 'board', label: 'Board', icon: Kanban },
                { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
                { id: 'split', label: 'Split', icon: Columns2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    active ? 'bg-surface text-fg shadow-sm' : 'text-fg-secondary hover:text-fg'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-tertiary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks…"
              aria-label="Search tasks"
              className="w-44 rounded-lg border border-line bg-surface py-1.5 pl-8 pr-2.5 text-[12.5px] text-fg placeholder:text-fg-tertiary outline-none focus:border-accent"
            />
          </div>

          {/* Priority filter */}
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-fg-secondary outline-none focus:border-accent"
          >
            <option value="">All priorities</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].label}
              </option>
            ))}
          </select>

          {/* Assignee filter */}
          <select
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="max-w-[180px] rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-fg-secondary outline-none focus:border-accent"
          >
            <option value="">All assignees</option>
            <option value="__unassigned__">Unassigned</option>
            {assigneeOptions.map((email) => (
              <option key={email} value={email}>
                {email}
              </option>
            ))}
          </select>

          {/* Primary CTA */}
          <button
            type="button"
            onClick={() => openCreateDrawer()}
            className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12.5px] font-medium text-on-accent outline-none hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New task</span>
          </button>
        </div>
      </header>

      {/* Content */}
      {loading && tasks.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface px-6 py-12 text-center text-[13.5px] text-fg-secondary">
          Loading tasks…
        </div>
      ) : viewMode === 'board' ? (
        renderBoard(false)
      ) : viewMode === 'calendar' ? (
        renderCalendar()
      ) : (
        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
          {renderBoard(true)}
          {renderCalendar()}
        </div>
      )}

      {/* Slide-over Task Detail / Create Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
            className="anim-backdrop-in fixed inset-0 bg-scrim/30"
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={drawerMode === 'create' ? 'New task' : selectedTask?.title || 'Task details'}
            className="anim-panel-in relative z-10 flex h-full w-full max-w-[460px] flex-col border-l border-line bg-bg text-fg shadow-popover"
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h2 className="text-[15px] font-semibold">
                {drawerMode === 'create' ? 'New task' : 'Task details'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close task drawer"
                className="btn-press rounded-md p-1 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitDrawer} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {drawerError && (
                  <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-[12.5px] text-danger-fg">
                    {drawerError}
                  </p>
                )}

                <div>
                  <label htmlFor="task-title" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                    Title
                  </label>
                  <input
                    ref={titleInputRef}
                    id="task-title"
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="What needs to get done?"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[14px] font-medium text-fg placeholder:text-fg-tertiary outline-none focus:border-accent"
                  />
                </div>

                <div>
                  <label htmlFor="task-description" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                    Description
                  </label>
                  <textarea
                    id="task-description"
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Notes, links, acceptance criteria…"
                    className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-fg placeholder:text-fg-tertiary outline-none focus:border-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="task-status" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                      Status
                    </label>
                    <select
                      id="task-status"
                      value={form.status}
                      onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as TaskStatus }))}
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] text-fg outline-none focus:border-accent"
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_META[s].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="task-priority" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                      Priority
                    </label>
                    <select
                      id="task-priority"
                      value={form.priority}
                      onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))}
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] text-fg outline-none focus:border-accent"
                    >
                      {TASK_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {PRIORITY_META[p].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="task-assignee" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                    Assignee
                  </label>
                  <select
                    id="task-assignee"
                    value={form.assignee_email}
                    onChange={(e) => setForm((f) => ({ ...f, assignee_email: e.target.value }))}
                    className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] text-fg outline-none focus:border-accent"
                  >
                    <option value="">Unassigned</option>
                    {assigneeOptions.map((email) => (
                      <option key={email} value={email}>
                        {email}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="task-start-date" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                      Start date
                    </label>
                    <input
                      id="task-start-date"
                      type="date"
                      value={form.start_date}
                      onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-fg outline-none focus:border-accent"
                    />
                  </div>

                  <div>
                    <label htmlFor="task-due-date" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                      Due date
                    </label>
                    <input
                      id="task-due-date"
                      type="date"
                      value={form.due_date}
                      onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-fg outline-none focus:border-accent"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="task-tags" className="mb-1 block text-[12px] font-medium text-fg-secondary">
                    Tags (comma-separated)
                  </label>
                  <input
                    id="task-tags"
                    type="text"
                    value={form.tagsText}
                    onChange={(e) => setForm((f) => ({ ...f, tagsText: e.target.value }))}
                    placeholder="design, q4, bug"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-fg placeholder:text-fg-tertiary outline-none focus:border-accent"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="task-linked-page" className="block text-[12px] font-medium text-fg-secondary">
                      Linked page
                    </label>
                    {form.linked_page_id && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenPage(form.linked_page_id);
                          setDrawerOpen(false);
                        }}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
                      >
                        <span>Open page</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <select
                    id="task-linked-page"
                    value={form.linked_page_id}
                    onChange={(e) => setForm((f) => ({ ...f, linked_page_id: e.target.value }))}
                    className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] text-fg outline-none focus:border-accent"
                  >
                    <option value="">No linked page</option>
                    {livePages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title || 'Untitled'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3.5">
                {drawerMode === 'edit' && selectedTaskId ? (
                  confirmDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDelete()}
                        className="btn-press rounded-lg bg-danger px-2.5 py-1.5 text-[12px] font-medium text-on-danger outline-none hover:opacity-90 disabled:opacity-50"
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg px-2 py-1.5 text-[12px] text-fg-secondary hover:bg-hover"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmDelete(true)}
                      className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-danger-subtle px-3 py-1.5 text-[12.5px] font-medium text-danger-fg outline-none hover:bg-danger/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setDrawerOpen(false)}
                    className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] font-medium text-fg-secondary outline-none hover:bg-hover"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-press rounded-lg bg-accent px-3.5 py-1.5 text-[12.5px] font-medium text-on-accent outline-none hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : drawerMode === 'create' ? 'Create task' : 'Save changes'}
                  </button>
                </div>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
