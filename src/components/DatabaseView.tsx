'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DatabaseSchema,
  DatabaseView as DatabaseViewRecord,
  DatabaseViewType,
  Page,
  PropertyDefinition,
} from '@/lib/types';

interface DatabaseViewProps {
  databaseId: string;
  initialDatabase?: Page | null;
  allPages?: Page[];
  onOpenPage: (pageId: string) => void;
}

const COLOR_BADGE_MAP: Record<string, string> = {
  neutral: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  blue: 'bg-sky-50 text-sky-700 border-sky-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
};

function getBadgeClass(color?: string): string {
  return COLOR_BADGE_MAP[color ?? 'neutral'] ?? COLOR_BADGE_MAP.neutral;
}

export function DatabaseView({
  databaseId,
  initialDatabase,
  allPages = [],
  onOpenPage,
}: DatabaseViewProps) {
  const [database, setDatabase] = useState<Page | null>(initialDatabase ?? null);
  const [items, setItems] = useState<Page[]>([]);
  const [views, setViews] = useState<DatabaseViewRecord[]>([]);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortProp, setSortProp] = useState<string>('position');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [newItemTitle, setNewItemTitle] = useState('');
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [itemsRes, viewsRes] = await Promise.all([
        fetch(`/api/v1/databases/${databaseId}/items`),
        fetch(`/api/v1/databases/${databaseId}/views`),
      ]);
      if (itemsRes.ok) {
        const data = (await itemsRes.json()) as { database: Page; items: Page[] };
        setDatabase(data.database);
        setItems(data.items ?? []);
      }
      if (viewsRes.ok) {
        const vData = (await viewsRes.json()) as { views: DatabaseViewRecord[] };
        const loadedViews = vData.views ?? [];
        setViews(loadedViews);
        setActiveViewId((prev) => prev ?? loadedViews[0]?.id ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, [databaseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const schema: DatabaseSchema = useMemo(
    () => database?.database_schema ?? { properties: [] },
    [database]
  );

  const activeView = useMemo(
    () => views.find((v) => v.id === activeViewId) ?? views[0] ?? null,
    [views, activeViewId]
  );

  const viewType: DatabaseViewType = activeView?.view_type ?? 'table';

  const statusProp = useMemo(
    () => schema.properties.find((p) => p.type === 'status' || p.type === 'select') ?? null,
    [schema]
  );

  const filteredItems = useMemo(() => {
    let list = items;
    if (search.trim()) {
      const needle = search.trim().toLowerCase();
      list = list.filter((p) => p.title.toLowerCase().includes(needle));
    }
    if (statusFilter && statusProp) {
      list = list.filter((p) => (p.properties ?? {})[statusProp.id] === statusFilter);
    }
    if (sortProp !== 'position') {
      list = [...list].sort((a, b) => {
        const av = sortProp === 'title' ? a.title : (a.properties ?? {})[sortProp];
        const bv = sortProp === 'title' ? b.title : (b.properties ?? {})[sortProp];
        const aStr = av === undefined || av === null ? '' : String(av);
        const bStr = bv === undefined || bv === null ? '' : String(bv);
        if (!aStr && !bStr) return 0;
        if (!aStr) return 1;
        if (!bStr) return -1;
        return sortDir === 'asc' ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
      });
    }
    return list;
  }, [items, search, statusFilter, statusProp, sortProp, sortDir]);

  const handlePatchProperty = async (pageId: string, patch: Record<string, unknown>) => {
    setItems((prev) =>
      prev.map((p) =>
        p.id === pageId ? { ...p, properties: { ...(p.properties ?? {}), ...patch } } : p
      )
    );
    const res = await fetch(`/api/v1/pages/${pageId}/properties`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { page: Page };
      setItems((prev) => prev.map((p) => (p.id === pageId ? data.page : p)));
    }
  };

  const handleCreateItem = async (defaultProps: Record<string, unknown> = {}) => {
    const title = newItemTitle.trim() || 'New item';
    setNewItemTitle('');
    const res = await fetch(`/api/v1/databases/${databaseId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, properties: defaultProps }),
    });
    if (res.ok) {
      const data = (await res.json()) as { page: Page };
      setItems((prev) => [...prev, data.page]);
    }
  };

  const handleCreateView = async (type: DatabaseViewType) => {
    const res = await fetch(`/api/v1/databases/${databaseId}/views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: type === 'board' ? 'Board' : type === 'list' ? 'List' : 'Table',
        view_type: type,
        config: type === 'board' && statusProp ? { group_by: statusProp.id } : {},
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { view: DatabaseViewRecord };
      setViews((prev) => [...prev, data.view]);
      setActiveViewId(data.view.id);
    }
  };

  const renderPropertyCell = (item: Page, prop: PropertyDefinition) => {
    const val = (item.properties ?? {})[prop.id];

    if (prop.type === 'status' || prop.type === 'priority' || prop.type === 'select') {
      const strVal = typeof val === 'string' ? val : '';
      const opt = prop.options?.find((o) => o.id === strVal);
      return (
        <select
          value={strVal}
          onChange={(e) => void handlePatchProperty(item.id, { [prop.id]: e.target.value || null })}
          className={`rounded border px-1.5 py-0.5 text-xs outline-none ${getBadgeClass(opt?.color)}`}
        >
          <option value="">—</option>
          {(prop.options ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }

    if (prop.type === 'date') {
      const strVal = typeof val === 'string' ? val.slice(0, 10) : '';
      return (
        <input
          type="date"
          value={strVal}
          onChange={(e) => void handlePatchProperty(item.id, { [prop.id]: e.target.value || null })}
          className="rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-xs text-neutral-700 outline-none focus:border-neutral-400"
        />
      );
    }

    if (prop.type === 'checkbox') {
      return (
        <input
          type="checkbox"
          checked={Boolean(val)}
          onChange={(e) => void handlePatchProperty(item.id, { [prop.id]: e.target.checked })}
          className="h-3.5 w-3.5 accent-neutral-900"
        />
      );
    }

    if (prop.type === 'number') {
      const numVal = typeof val === 'number' ? String(val) : '';
      return (
        <input
          type="number"
          defaultValue={numVal}
          onBlur={(e) => {
            const raw = e.target.value.trim();
            void handlePatchProperty(item.id, { [prop.id]: raw === '' ? null : Number(raw) });
          }}
          className="w-20 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-xs text-neutral-700 outline-none focus:border-neutral-400"
        />
      );
    }

    if (prop.type === 'multi_select') {
      const arr = Array.isArray(val) ? val.map(String) : [];
      return (
        <input
          type="text"
          defaultValue={arr.join(', ')}
          placeholder="tag1, tag2"
          onBlur={(e) => {
            const next = e.target.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            void handlePatchProperty(item.id, { [prop.id]: next });
          }}
          className="w-28 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-xs text-neutral-700 outline-none focus:border-neutral-400"
        />
      );
    }

    if (prop.type === 'relation') {
      const linked = Array.isArray(val) ? val.map(String) : [];
      const firstId = linked[0] ?? '';
      return (
        <select
          value={firstId}
          onChange={(e) =>
            void handlePatchProperty(item.id, {
              [prop.id]: e.target.value ? [e.target.value] : [],
            })
          }
          className="max-w-[9rem] rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-xs text-neutral-700 outline-none"
        >
          <option value="">None</option>
          {allPages
            .filter((p) => p.id !== item.id && p.id !== databaseId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
        </select>
      );
    }

    const textVal = typeof val === 'string' ? val : '';
    return (
      <input
        type={prop.type === 'url' ? 'url' : 'text'}
        defaultValue={textVal}
        placeholder="—"
        onBlur={(e) =>
          void handlePatchProperty(item.id, { [prop.id]: e.target.value.trim() || null })
        }
        className="w-28 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-neutral-700 outline-none hover:border-neutral-200 focus:border-neutral-400 focus:bg-white"
      />
    );
  };

  if (loading && !database) {
    return (
      <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-6 text-center text-xs text-neutral-500">
        Loading database...
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2">
        <div className="flex flex-wrap items-center gap-1">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setActiveViewId(v.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                v.id === activeView?.id
                  ? 'bg-neutral-900 text-white'
                  : 'text-neutral-600 hover:bg-neutral-100'
              }`}
            >
              {v.name}
            </button>
          ))}
          <select
            aria-label="Add database view"
            value=""
            onChange={(e) => {
              const vt = e.target.value as DatabaseViewType;
              if (vt) void handleCreateView(vt);
            }}
            className="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-600 outline-none hover:bg-neutral-100"
          >
            <option value="">+ View</option>
            <option value="table">Table</option>
            <option value="board">Board</option>
            <option value="list">List</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter items..."
            className="w-36 rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-800 outline-none focus:border-neutral-400 focus:bg-white"
          />
          {statusProp && (
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-700 outline-none"
            >
              <option value="">All {statusProp.name}</option>
              {(statusProp.options ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Sort by"
            value={`${sortProp}:${sortDir}`}
            onChange={(e) => {
              const [p, d] = e.target.value.split(':');
              setSortProp(p);
              setSortDir((d as 'asc' | 'desc') || 'asc');
            }}
            className="rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-700 outline-none"
          >
            <option value="position:asc">Manual order</option>
            <option value="title:asc">Title A–Z</option>
            <option value="due_date:asc">Due Date ↑</option>
            <option value="priority:desc">Priority ↓</option>
          </select>
        </div>
      </div>

      {viewType === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 text-neutral-500">
                <th className="py-1.5 pr-3 font-medium">Title</th>
                {schema.properties.map((prop) => (
                  <th key={prop.id} className="px-2 py-1.5 font-medium">
                    {prop.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filteredItems.map((item) => (
                <tr key={item.id} className="hover:bg-neutral-50/70">
                  <td className="py-1.5 pr-3">
                    <button
                      type="button"
                      onClick={() => onOpenPage(item.id)}
                      className="font-medium text-neutral-900 hover:underline"
                    >
                      {item.icon ? `${item.icon} ` : ''}
                      {item.title}
                    </button>
                  </td>
                  {schema.properties.map((prop) => (
                    <td key={prop.id} className="px-2 py-1.5">
                      {renderPropertyCell(item, prop)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viewType === 'board' && statusProp && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {(statusProp.options ?? []).map((opt) => {
            const colItems = filteredItems.filter(
              (p) => (p.properties ?? {})[statusProp.id] === opt.id
            );
            return (
              <div
                key={opt.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedPageId) {
                    void handlePatchProperty(draggedPageId, { [statusProp.id]: opt.id });
                    setDraggedPageId(null);
                  }
                }}
                className="flex w-64 shrink-0 flex-col rounded-lg border border-neutral-200 bg-neutral-50/60 p-2.5"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getBadgeClass(
                      opt.color
                    )}`}
                  >
                    {opt.label}
                  </span>
                  <span className="text-[11px] text-neutral-400">{colItems.length}</span>
                </div>

                <div className="flex flex-1 flex-col gap-2">
                  {colItems.map((item) => {
                    const due = (item.properties ?? {}).due_date;
                    const prio = (item.properties ?? {}).priority;
                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={() => setDraggedPageId(item.id)}
                        className="cursor-grab rounded-md border border-neutral-200 bg-white p-2.5 shadow-2xs active:cursor-grabbing"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenPage(item.id)}
                          className="text-left text-xs font-medium text-neutral-900 hover:underline"
                        >
                          {item.icon ? `${item.icon} ` : ''}
                          {item.title}
                        </button>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500">
                          {typeof prio === 'string' && prio && (
                            <span className="rounded bg-neutral-100 px-1.5 py-0.5">{prio}</span>
                          )}
                          {typeof due === 'string' && due && (
                            <span>Due {due.slice(0, 10)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => void handleCreateItem({ [statusProp.id]: opt.id })}
                  className="mt-2 rounded border border-dashed border-neutral-300 py-1 text-xs text-neutral-500 hover:bg-white hover:text-neutral-800"
                >
                  + Add card
                </button>
              </div>
            );
          })}
        </div>
      )}

      {viewType === 'list' && (
        <div className="divide-y divide-neutral-100">
          {filteredItems.map((item) => {
            const statusVal = statusProp ? (item.properties ?? {})[statusProp.id] : null;
            const dueVal = (item.properties ?? {}).due_date;
            return (
              <div key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenPage(item.id)}
                  className="font-medium text-neutral-900 hover:underline"
                >
                  {item.icon ? `${item.icon} ` : ''}
                  {item.title}
                </button>
                <div className="flex items-center gap-2">
                  {typeof statusVal === 'string' && statusVal && (
                    <span className="rounded bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-700">
                      {statusVal}
                    </span>
                  )}
                  {typeof dueVal === 'string' && dueVal && (
                    <span className="text-[11px] text-neutral-500">{dueVal.slice(0, 10)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex gap-2 border-t border-neutral-100 pt-2">
        <input
          type="text"
          value={newItemTitle}
          onChange={(e) => setNewItemTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleCreateItem(
                statusProp?.options?.[0] ? { [statusProp.id]: statusProp.options[0].id } : {}
              );
            }
          }}
          placeholder="+ New item..."
          className="min-w-0 flex-1 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs text-neutral-800 outline-none focus:border-neutral-400 focus:bg-white"
        />
        <button
          type="button"
          onClick={() =>
            void handleCreateItem(
              statusProp?.options?.[0] ? { [statusProp.id]: statusProp.options[0].id } : {}
            )
          }
          className="rounded-md bg-neutral-900 px-3 py-1 text-xs font-medium text-white hover:bg-neutral-800"
        >
          Add
        </button>
      </div>
    </div>
  );
}
