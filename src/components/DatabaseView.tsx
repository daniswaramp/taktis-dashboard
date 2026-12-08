'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Calendar as CalendarIcon,
  CaseSensitive,
  CheckSquare,
  ChevronsRight,
  CircleDot,
  ExternalLink,
  FileText,
  Flag,
  Globe,
  Hash,
  History,
  Kanban,
  Link2,
  List as ListIcon,
  Maximize2,
  Plus,
  Search,
  Table2,
  Tag,
  Upload,
  User,
  X,
} from 'lucide-react';
import { inferDatabaseSchemaFromRows, parseCsvWithHeaders } from '@/lib/notion-import';
import type {
  ActivityLogEntry,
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

const NOTION_BADGE_MAP: Record<string, string> = {
  neutral: 'bg-[#E3E2E0]/70 text-[#32302C] dark:bg-[#373737] dark:text-[#E3E2E0]',
  blue: 'bg-[#D3E5EF] text-[#183347] dark:bg-[#1D3B54] dark:text-[#9DC3E6]',
  amber: 'bg-[#FDECC8] text-[#402C1B] dark:bg-[#4A3B1C] dark:text-[#F2D591]',
  emerald: 'bg-[#DBEDDB] text-[#1C3829] dark:bg-[#214232] dark:text-[#9FD9B7]',
  rose: 'bg-[#FFE2DD] text-[#5D1715] dark:bg-[#4E2828] dark:text-[#F1A6A6]',
};

function getBadgeClass(color?: string): string {
  return NOTION_BADGE_MAP[color ?? 'neutral'] ?? NOTION_BADGE_MAP.neutral;
}

function PropertyIcon({ type }: { type: PropertyDefinition['type'] }) {
  const cls = 'h-3.5 w-3.5 shrink-0 n-muted';
  switch (type) {
    case 'status': return <CircleDot className={cls} />;
    case 'priority': return <Flag className={cls} />;
    case 'select':
    case 'multi_select': return <Tag className={cls} />;
    case 'date': return <CalendarIcon className={cls} />;
    case 'person': return <User className={cls} />;
    case 'url': return <Link2 className={cls} />;
    case 'number': return <Hash className={cls} />;
    case 'checkbox': return <CheckSquare className={cls} />;
    default: return <CaseSensitive className={cls} />;
  }
}

function ViewTabIcon({ type }: { type: DatabaseViewType }) {
  const cls = 'h-3.5 w-3.5';
  switch (type) {
    case 'board': return <Kanban className={cls} />;
    case 'list': return <ListIcon className={cls} />;
    case 'calendar': return <CalendarIcon className={cls} />;
    default: return <Table2 className={cls} />;
  }
}

function SiteFavicon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  let hostname = '';
  try {
    hostname = new URL(url.startsWith('http') ? url : `https://${url}`).hostname;
  } catch {
    hostname = '';
  }

  if (!hostname || failed) {
    return <Globe className="h-3.5 w-3.5 shrink-0 n-muted" />;
  }

  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`}
      alt=""
      width={14}
      height={14}
      onError={() => setFailed(true)}
      className="h-3.5 w-3.5 shrink-0 rounded-[2px]"
    />
  );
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
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [flashedId, setFlashedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [peekItemId, setPeekItemId] = useState<string | null>(null);
  const [peekTab, setPeekTab] = useState<'details' | 'history'>('details');
  const [peekActivity, setPeekActivity] = useState<ActivityLogEntry[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [csvImportStatus, setCsvImportStatus] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [glideStyle, setGlideStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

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

  const dateProp = useMemo(
    () => schema.properties.find((p) => p.type === 'date') ?? null,
    [schema]
  );

  useEffect(() => {
    const id = activeView?.id;
    if (!id) return;
    const btn = tabRefs.current[id];
    if (btn) {
      setGlideStyle({ left: btn.offsetLeft, width: btn.offsetWidth });
    }
  }, [activeView?.id, views.length]);

  const peekItem = useMemo(
    () => items.find((i) => i.id === peekItemId) ?? null,
    [items, peekItemId]
  );

  useEffect(() => {
    if (!peekItemId || peekTab !== 'history') return;
    let active = true;
    setLoadingActivity(true);
    void fetch(`/api/v1/activity?entity_id=${encodeURIComponent(peekItemId)}&limit=25`)
      .then((res) => (res.ok ? res.json() : { activity: [] }))
      .then((data: { activity?: ActivityLogEntry[] }) => {
        if (active) setPeekActivity(data.activity ?? []);
      })
      .finally(() => {
        if (active) setLoadingActivity(false);
      });
    return () => {
      active = false;
    };
  }, [peekItemId, peekTab]);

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

  const triggerFlash = (id: string) => {
    setFlashedId(id);
    setTimeout(() => setFlashedId((prev) => (prev === id ? null : prev)), 900);
  };

  const handlePatchProperty = useCallback(
    async (pageId: string, patch: Record<string, unknown>) => {
      triggerFlash(pageId);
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
    },
    []
  );

  useEffect(() => {
    if (!peekItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPeekItemId(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && statusProp?.options && statusProp.options.length > 0) {
        const opts = statusProp.options;
        const currVal = (peekItem.properties ?? {})[statusProp.id];
        const currIdx = opts.findIndex((o) => o.id === currVal);
        if (e.key === ']') {
          e.preventDefault();
          const nextOpt = opts[(currIdx + 1) % opts.length];
          void handlePatchProperty(peekItem.id, { [statusProp.id]: nextOpt.id });
        } else if (e.key === '[') {
          e.preventDefault();
          const prevOpt = opts[(currIdx - 1 + opts.length) % opts.length];
          void handlePatchProperty(peekItem.id, { [statusProp.id]: prevOpt.id });
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const doneOpt = opts[opts.length - 1];
          void handlePatchProperty(peekItem.id, { [statusProp.id]: doneOpt.id });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [peekItem, statusProp, handlePatchProperty]);

  const handleImportCsvFile = async (file: File | null) => {
    if (!file) return;
    setCsvImportStatus('Parsing CSV...');
    try {
      const csvText = await file.text();
      const { headers, rows } = parseCsvWithHeaders(csvText);
      if (headers.length === 0 && rows.length === 0) {
        setCsvImportStatus('CSV has no columns or data rows.');
        return;
      }

      const { titleColumn, schema: inferredSchema, mapRowProperties } = inferDatabaseSchemaFromRows(rows, headers);
      const currentSchemaProps = schema.properties ?? [];
      const existingById = new Map(currentSchemaProps.map((p) => [p.id, p]));
      const mergedProps: PropertyDefinition[] = [...currentSchemaProps];
      let schemaChanged = false;

      for (const prop of inferredSchema.properties) {
        if (!existingById.has(prop.id)) {
          mergedProps.push(prop);
          schemaChanged = true;
        }
      }

      if (schemaChanged) {
        setCsvImportStatus('Updating database columns...');
        const patchRes = await fetch(`/api/v1/pages/${databaseId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            is_database: true,
            database_schema: { properties: mergedProps },
          }),
        });
        if (!patchRes.ok) {
          throw new Error('Failed to merge CSV columns into database schema');
        }
      }

      const validPropIds = new Set(mergedProps.map((p) => p.id));
      for (let i = 0; i < rows.length; i++) {
        setCsvImportStatus(`Importing row ${i + 1}/${rows.length}...`);
        const row = rows[i];
        const title = (row[titleColumn] ?? '').trim() || 'Untitled';
        const rawProps = mapRowProperties(row);
        const filteredProps: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(rawProps)) {
          if (validPropIds.has(k)) filteredProps[k] = v;
        }
        const itemRes = await fetch(`/api/v1/databases/${databaseId}/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, properties: filteredProps }),
        });
        if (!itemRes.ok) {
          throw new Error(`Failed to import CSV row "${title}"`);
        }
      }

      setCsvImportStatus(null);
      await loadData();
    } catch (err) {
      setCsvImportStatus(err instanceof Error ? err.message : 'Failed to import CSV');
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
      triggerFlash(data.page.id);
    }
  };

  const handleCreateView = async (type: DatabaseViewType) => {
    const labelMap: Record<DatabaseViewType, string> = {
      table: 'Table',
      board: 'Board',
      list: 'List',
      calendar: 'Calendar',
    };
    const res = await fetch(`/api/v1/databases/${databaseId}/views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: labelMap[type] ?? 'Table',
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
          className={`rounded-[3px] px-1.5 py-0.5 text-[12px] font-medium outline-none transition-colors ${getBadgeClass(
            opt?.color
          )}`}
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
          className="n-border rounded-[3px] border bg-transparent px-1.5 py-0.5 text-[12px] outline-none focus:border-[#2383E2]"
        />
      );
    }

    if (prop.type === 'checkbox') {
      return (
        <input
          type="checkbox"
          checked={Boolean(val)}
          onChange={(e) => void handlePatchProperty(item.id, { [prop.id]: e.target.checked })}
          className="h-3.5 w-3.5 accent-[#2383E2]"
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
          className="n-border w-20 rounded-[3px] border bg-transparent px-1.5 py-0.5 text-[12px] outline-none focus:border-[#2383E2]"
        />
      );
    }

    if (prop.type === 'multi_select') {
      const arr = Array.isArray(val) ? val.map(String) : [];
      return (
        <div className="min-w-[140px]">
          {arr.length > 0 && (
            <div className="mb-1 flex flex-wrap gap-1">
              {arr.map((tag) => {
                const matched = prop.options?.find(
                  (o) => o.id === tag || o.label.toLowerCase() === tag.toLowerCase()
                );
                return (
                  <span
                    key={tag}
                    className={`rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium ${getBadgeClass(
                      matched?.color
                    )}`}
                  >
                    {matched?.label ?? tag}
                  </span>
                );
              })}
            </div>
          )}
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
            className="n-border w-full min-w-[120px] rounded-[3px] border border-transparent bg-transparent px-1 py-0.5 text-[11.5px] outline-none hover:border-neutral-300 focus:border-[#2383E2]"
          />
        </div>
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
          className="n-border max-w-[9rem] rounded-[3px] border bg-transparent px-1.5 py-0.5 text-[12px] outline-none"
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
    if (prop.type === 'url') {
      return (
        <div className="flex min-w-[140px] items-center gap-1.5">
          {textVal && <SiteFavicon url={textVal} />}
          <input
            type="url"
            defaultValue={textVal}
            placeholder="https://..."
            onBlur={(e) =>
              void handlePatchProperty(item.id, { [prop.id]: e.target.value.trim() || null })
            }
            className="w-full min-w-[110px] rounded-[3px] border border-transparent bg-transparent px-1 py-0.5 text-[12px] underline decoration-neutral-300 underline-offset-2 outline-none hover:border-neutral-300 focus:border-[#2383E2]"
          />
          {textVal && (
            <a
              href={textVal.startsWith('http') ? textVal : `https://${textVal}`}
              target="_blank"
              rel="noreferrer"
              title="Open URL"
              className="n-muted hover:text-[#2383E2]"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      );
    }

    return (
      <input
        type="text"
        defaultValue={textVal}
        placeholder="—"
        onBlur={(e) =>
          void handlePatchProperty(item.id, { [prop.id]: e.target.value.trim() || null })
        }
        className="w-full min-w-[140px] rounded-[3px] border border-transparent bg-transparent px-1.5 py-0.5 text-[12px] outline-none hover:border-neutral-300 focus:border-[#2383E2]"
      />
    );
  };

  if (loading && !database) {
    return (
      <div className="n-border n-muted rounded-[6px] border p-6 text-center text-xs">
        Loading database...
      </div>
    );
  }

  return (
    <div className="n-surface relative">
      <div className="n-border mb-2 flex flex-wrap items-center justify-between gap-2 border-b">
        <div ref={tabBarRef} className="relative flex flex-wrap items-center gap-1">
          {views.map((v) => {
            const isActive = v.id === activeView?.id;
            return (
              <button
                key={v.id}
                ref={(el) => {
                  tabRefs.current[v.id] = el;
                }}
                type="button"
                onClick={() => setActiveViewId(v.id)}
                className={`btn-press relative inline-flex items-center gap-1.5 px-2.5 py-2 text-[13px] transition-colors ${
                  isActive ? 'font-medium' : 'n-muted n-hover rounded-t-[4px]'
                }`}
              >
                <ViewTabIcon type={v.view_type} />
                <span>{v.name}</span>
              </button>
            );
          })}
          {glideStyle.width > 0 && (
            <span
              className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-current transition-[transform,width] duration-200"
              style={{
                width: `${glideStyle.width}px`,
                transform: `translateX(${glideStyle.left}px)`,
                transitionTimingFunction: 'var(--ease-out)',
              }}
            />
          )}
          <select
            aria-label="Add database view"
            value=""
            onChange={(e) => {
              const vt = e.target.value as DatabaseViewType;
              if (vt) void handleCreateView(vt);
            }}
            className="n-muted n-hover rounded-[4px] bg-transparent px-2 py-1 text-[12px] outline-none"
          >
            <option value="">+ View</option>
            <option value="table">Table</option>
            <option value="board">Board</option>
            <option value="list">List</option>
            <option value="calendar">Calendar</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pb-1.5">
          <div className="relative">
            <Search className="n-muted pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter items..."
              className="n-border w-36 rounded-[4px] border bg-transparent py-1 pl-7 pr-2 text-[12px] outline-none focus:border-[#2383E2]"
            />
          </div>
          {statusProp && (
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="n-border n-muted rounded-[4px] border bg-transparent px-2 py-1 text-[12px] outline-none"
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
            className="n-border n-muted rounded-[4px] border bg-transparent px-2 py-1 text-[12px] outline-none"
          >
            <option value="position:asc">Manual order</option>
            <option value="title:asc">Title A–Z</option>
            <option value="due_date:asc">Due Date ↑</option>
            <option value="priority:desc">Priority ↓</option>
          </select>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const chosen = e.target.files?.[0] ?? null;
              e.target.value = '';
              void handleImportCsvFile(chosen);
            }}
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            title="Import rows & columns from a .csv file"
            className="btn-press n-border n-muted n-hover inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[12px]"
          >
            <Upload className="h-3 w-3" />
            <span>Import CSV</span>
          </button>
        </div>
      </div>

      {csvImportStatus && (
        <div className="n-border n-muted mb-2 rounded-[4px] border px-2.5 py-1.5 text-[12px]">
          {csvImportStatus}
        </div>
      )}

      {viewType === 'table' && (
        <div key={activeView?.id ?? 'table'} className="anim-view n-border overflow-x-auto border-t">
          <table className="min-w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="n-border n-muted border-b text-[12px]">
                <th className="n-border min-w-[240px] border-r px-3 py-2 font-normal">
                  <span className="inline-flex items-center gap-1.5">
                    <CaseSensitive className="h-3.5 w-3.5" />
                    <span>Title</span>
                  </span>
                </th>
                {schema.properties.map((prop) => (
                  <th
                    key={prop.id}
                    className="n-border min-w-[140px] whitespace-nowrap border-r px-3 py-2 font-normal last:border-r-0"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <PropertyIcon type={prop.type} />
                      <span>{prop.name}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredItems.length === 0 && (
                <tr>
                  <td
                    colSpan={1 + schema.properties.length}
                    className="n-muted px-3 py-6 text-center text-xs"
                  >
                    No items yet — click <strong>New</strong> below or <strong>Import CSV</strong> above.
                  </td>
                </tr>
              )}
              {filteredItems.map((item) => (
                <tr
                  key={item.id}
                  className={`n-border n-hover group border-b ${
                    flashedId === item.id ? 'anim-flash' : ''
                  }`}
                >
                  <td className="n-border border-r px-2.5 py-1.5 font-medium">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPeekTab('details');
                          setPeekItemId(item.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:underline"
                      >
                        {item.icon ? (
                          <span className="shrink-0 text-xs">{item.icon}</span>
                        ) : (
                          <FileText className="n-muted h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">{item.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPeekTab('details');
                          setPeekItemId(item.id);
                        }}
                        className="row-open-pill n-border n-muted rounded-[3px] border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider"
                      >
                        Open
                      </button>
                    </div>
                  </td>
                  {schema.properties.map((prop) => (
                    <td key={prop.id} className="n-border border-r px-2.5 py-1.5 last:border-r-0">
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
        <div key={activeView?.id ?? 'board'} className="anim-view flex gap-3 overflow-x-auto pb-2 pt-2">
          {(statusProp.options ?? []).map((opt) => {
            const colItems = filteredItems.filter(
              (p) => (p.properties ?? {})[statusProp.id] === opt.id
            );
            const isDragOver = dragOverColId === opt.id;
            return (
              <div
                key={opt.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverColId !== opt.id) setDragOverColId(opt.id);
                }}
                onDragLeave={() => {
                  if (dragOverColId === opt.id) setDragOverColId(null);
                }}
                onDrop={() => {
                  setDragOverColId(null);
                  if (draggedPageId) {
                    void handlePatchProperty(draggedPageId, { [statusProp.id]: opt.id });
                    setDraggedPageId(null);
                  }
                }}
                className={`flex w-64 shrink-0 flex-col rounded-[6px] p-2 transition-colors duration-150 ${
                  isDragOver ? 'ring-2 ring-[#2383E2]/50 bg-[#2383E2]/5' : ''
                }`}
              >
                <div className="mb-2 flex items-center gap-2 px-1">
                  <span
                    className={`rounded-[3px] px-1.5 py-0.5 text-[12px] font-medium ${getBadgeClass(
                      opt.color
                    )}`}
                  >
                    {opt.label}
                  </span>
                  <span className="n-muted text-xs">{colItems.length}</span>
                </div>

                <div className="flex flex-1 flex-col gap-2">
                  {colItems.map((item) => {
                    const due = (item.properties ?? {}).due_date;
                    const prio = (item.properties ?? {}).priority;
                    const urlVal = (item.properties ?? {}).url;
                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={() => setDraggedPageId(item.id)}
                        onDragEnd={() => {
                          setDraggedPageId(null);
                          setDragOverColId(null);
                        }}
                        onClick={() => {
                          setPeekTab('details');
                          setPeekItemId(item.id);
                        }}
                        className="n-card-wrap cursor-pointer"
                      >
                        <div
                          className={`n-card-surface rounded-[4px] p-2.5 ${
                            flashedId === item.id ? 'anim-flash' : ''
                          }`}
                        >
                          <div className="flex items-start gap-1.5 text-[13px] font-medium">
                            {item.icon ? (
                              <span className="shrink-0 text-xs">{item.icon}</span>
                            ) : (
                              <FileText className="n-muted mt-0.5 h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>{item.title}</span>
                          </div>
                          <div className="n-muted mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                            {typeof prio === 'string' && prio && (
                              <span className="rounded-[3px] bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">
                                {prio}
                              </span>
                            )}
                            {typeof urlVal === 'string' && urlVal && <SiteFavicon url={urlVal} />}
                            {typeof due === 'string' && due && <span>{due.slice(0, 10)}</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => void handleCreateItem({ [statusProp.id]: opt.id })}
                  className="btn-press n-muted n-hover mt-2 flex items-center gap-1.5 rounded-[4px] px-2 py-1.5 text-left text-[12.5px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {viewType === 'list' && (
        <div key={activeView?.id ?? 'list'} className="anim-view n-border divide-y border-t border-b">
          {filteredItems.map((item) => {
            const statusVal = statusProp ? (item.properties ?? {})[statusProp.id] : null;
            const dueVal = (item.properties ?? {}).due_date;
            const urlVal = (item.properties ?? {}).url;
            const opt =
              typeof statusVal === 'string'
                ? statusProp?.options?.find((o) => o.id === statusVal)
                : undefined;
            return (
              <div
                key={item.id}
                onClick={() => {
                  setPeekTab('details');
                  setPeekItemId(item.id);
                }}
                className={`n-hover flex cursor-pointer items-center justify-between gap-3 px-2 py-2 text-[13px] ${
                  flashedId === item.id ? 'anim-flash' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {item.icon ? (
                    <span className="shrink-0 text-xs">{item.icon}</span>
                  ) : (
                    <FileText className="n-muted h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate font-medium">{item.title}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  {typeof urlVal === 'string' && urlVal && <SiteFavicon url={urlVal} />}
                  {typeof statusVal === 'string' && statusVal && (
                    <span
                      className={`rounded-[3px] px-1.5 py-0.5 text-[11.5px] font-medium ${getBadgeClass(
                        opt?.color
                      )}`}
                    >
                      {opt?.label ?? statusVal}
                    </span>
                  )}
                  {typeof dueVal === 'string' && dueVal && (
                    <span className="n-muted text-[12px]">{dueVal.slice(0, 10)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewType === 'calendar' && (
        <div key={activeView?.id ?? 'calendar'} className="anim-view n-border grid grid-cols-7 border-l border-t">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="n-border n-muted border-b border-r px-2 py-1 text-[11px] font-medium">
              {d}
            </div>
          ))}
          {(() => {
            const now = new Date();
            const year = now.getFullYear();
            const month = now.getMonth();
            const firstDay = new Date(year, month, 1);
            const offset = (firstDay.getDay() + 6) % 7;
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const cells = Array.from({ length: offset + daysInMonth }, (_, idx) =>
              idx < offset ? null : idx - offset + 1
            );
            return cells.map((day, idx) => {
              if (!day) {
                return <div key={`empty-${idx}`} className="n-border min-h-20 border-b border-r p-1.5" />;
              }
              const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(
                2,
                '0'
              )}`;
              const dayItems = filteredItems.filter((item) => {
                const raw = dateProp ? (item.properties ?? {})[dateProp.id] : null;
                return typeof raw === 'string' && raw.slice(0, 10) === dateKey;
              });
              const isToday = day === now.getDate();
              return (
                <div key={dateKey} className="n-border min-h-20 border-b border-r p-1.5">
                  <div className="n-muted mb-1 text-[11px]">
                    {isToday ? (
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#EB5757] font-medium text-white">
                        {day}
                      </span>
                    ) : (
                      day
                    )}
                  </div>
                  <div className="space-y-1">
                    {dayItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setPeekTab('details');
                          setPeekItemId(item.id);
                        }}
                        className="n-card-wrap w-full text-left"
                      >
                        <span className="n-card-surface block w-full truncate rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium">
                          {item.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            });
          })()}
        </div>
      )}

      <div className="n-border mt-2 flex gap-2 pt-2">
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
          className="n-border min-w-0 flex-1 rounded-[4px] border bg-transparent px-2.5 py-1 text-xs outline-none focus:border-[#2383E2]"
        />
        <button
          type="button"
          onClick={() =>
            void handleCreateItem(
              statusProp?.options?.[0] ? { [statusProp.id]: statusProp.options[0].id } : {}
            )
          }
          className="btn-press rounded-[4px] bg-[#2383E2] px-3 py-1 text-xs font-medium text-white hover:bg-[#1B6EC2]"
        >
          New
        </button>
      </div>

      {peekItem && (
        <aside className="anim-panel-in n-surface n-border fixed inset-x-0 bottom-0 top-14 z-40 flex w-full flex-col rounded-t-xl border-t shadow-2xl md:inset-x-auto md:top-0 md:right-0 md:max-w-[500px] md:rounded-none md:border-t-0 md:border-l">
          <div className="n-border n-muted flex items-center justify-between border-b px-4 py-2.5 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPeekItemId(null)}
                title="Close (Esc)"
                className="btn-press n-hover rounded-[4px] p-1"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenPage(peekItem.id)}
                className="btn-press n-hover inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[12px]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Open full page</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPeekItemId(null)}
              aria-label="Close side peek"
              className="btn-press n-hover rounded-[4px] p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="n-border flex gap-4 border-b px-6">
            <button
              type="button"
              onClick={() => setPeekTab('details')}
              className={`relative py-2 text-[13px] ${
                peekTab === 'details' ? 'font-medium' : 'n-muted'
              }`}
            >
              Details
              {peekTab === 'details' && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-current" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setPeekTab('history')}
              className={`relative inline-flex items-center gap-1.5 py-2 text-[13px] ${
                peekTab === 'history' ? 'font-medium' : 'n-muted'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>History</span>
              {peekTab === 'history' && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-current" />
              )}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5 md:px-8">
            <h2 className="mb-5 text-xl font-bold tracking-tight">
              {peekItem.icon ? `${peekItem.icon} ` : ''}
              {peekItem.title}
            </h2>

            {peekTab === 'details' ? (
              <div className="space-y-3 text-[13px]">
                {schema.properties.map((prop) => (
                  <div key={prop.id} className="grid grid-cols-[125px_1fr] items-center gap-2 py-1">
                    <span className="n-muted flex items-center gap-1.5 truncate">
                      <PropertyIcon type={prop.type} />
                      <span className="truncate">{prop.name}</span>
                    </span>
                    <div>{renderPropertyCell(peekItem, prop)}</div>
                  </div>
                ))}
                {peekItem.updated_by && (
                  <div className="grid grid-cols-[125px_1fr] items-center gap-2 py-1">
                    <span className="n-muted flex items-center gap-1.5">
                      {peekItem.updated_by.startsWith('agent:') ? (
                        <Bot className="h-3.5 w-3.5" />
                      ) : (
                        <User className="h-3.5 w-3.5" />
                      )}
                      <span>Updated by</span>
                    </span>
                    <span className="n-muted font-mono text-[12px]">{peekItem.updated_by}</span>
                  </div>
                )}
                <div className="n-border n-muted mt-4 border-t pt-3 text-[11.5px]">
                  Shortcuts: <code className="font-mono">⌘]</code> / <code className="font-mono">⌘[</code> cycle status · <code className="font-mono">⌘↵</code> mark done · <code className="font-mono">Esc</code> close
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {loadingActivity ? (
                  <p className="n-muted py-4 text-center">Loading history…</p>
                ) : peekActivity.length === 0 ? (
                  <p className="n-muted py-4 text-center">No recorded changes yet.</p>
                ) : (
                  peekActivity.map((entry) => (
                    <div key={entry.id} className="n-border rounded-[4px] border p-2.5">
                      <div className="n-muted flex items-center justify-between text-[11px]">
                        <span className="font-mono">{entry.actor}</span>
                        <span>{new Date(entry.created_at).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 font-medium">{entry.action}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
