# Project Database Upgrade Implementation Plan

**Goal:** Upgrade `taktis-dashboard` from a document/block workspace into a full Notion-style project database with typed properties, multi-view rendering (Table, Board, List), unified reminders, and AI-agent auditability.

**Architecture:** Keep Notion's unified `pages` model rather than splitting into separate `projects`/`tasks` tables. A database is a `Page` with `is_database = true` and a typed `database_schema` JSONB definition; every row or Kanban card is a child `Page` with `properties` JSONB, full block content, and attached files. All mutations flow through `src/lib/workspace.ts` so the UI, `/api/v1/*`, and `/api/mcp` share identical validation and activity logging.

**Constraints:**

* Minimal dependencies (native HTML5 drag-and-drop, `<input type="date">`, `<select>`, Tailwind CSS v4).

* Backward-compatible with existing `kanban` and `reminder` blocks.

* Enforce `public.is_allowed_user()` RLS on any new tables (`database_views`, `activity_log`).

* Keep `src/lib/*` pure and testable with `tsx --test tests/*.test.ts`.

## Phase 1: Database Schema & RLS (`supabase/schema.sql`)

* \[ \] **Extend `public.pages`:**

  * Add `is_database boolean not null default false`

  * Add `database_schema jsonb not null default '{"properties":[]}'::jsonb`

  * Add `properties jsonb not null default '{}'::jsonb`

  * Add `updated_by text`

  * Add GIN index `pages_properties_gin_idx on public.pages using gin (properties)`

* \[ \] **Extend `public.blocks`:**

  * Add `updated_by text`

* \[ \] **Create `public.database_views`:**

  * Columns: `id uuid primary key`, `database_id uuid references public.pages(id) on delete cascade`, `name text`, `view_type text` (`table | board | list | calendar`), `config jsonb` (`filters`, `sorts`, `group_by`, `visible_columns`), `position double precision`, `created_at`, `updated_at`

  * Enable RLS with `is_allowed_user()` select policy and add to `supabase_realtime` publication.

* \[ \] **Create `public.activity_log`:**

  * Columns: `id uuid primary key`, `entity_type text`, `entity_id uuid`, `actor text not null`, `action text not null`, `diff jsonb`, `created_at timestamptz default now()`

  * Index on `(entity_id, created_at desc)`

  * Enable RLS with `is_allowed_user()` select policy.

## Phase 2: Types, Validation & Service Layer (`src/lib/`)

* \[ \] **`src/lib/types.ts`:**

  * Define `PropertyType`: `'status' | 'priority' | 'select' | 'multi_select' | 'date' | 'person' | 'relation' | 'url' | 'number' | 'checkbox'`

  * Define `PropertyDefinition`, `DatabaseSchema`, `DatabaseView`, `DatabaseFilter`, `DatabaseSort`, and `ActivityLogEntry`

  * Implement `validateDatabaseSchema(schema)` and `validatePageProperties(schema, properties)` (reject unknown types, invalid dates, non-numeric numbers, malformed relation UUID arrays)

  * Add `'database_view'` to `BLOCK_TYPES` so databases can also be embedded inside other project pages.

* \[ \] **`src/lib/workspace.ts`:**

  * `queryDatabaseItems(databaseId, { filter, sort, groupBy, search })`

  * `updatePageProperties(pageId, patch, actor)` with partial merge + validation + `activity_log` insert

  * `createDatabaseView(...)`, `updateDatabaseView(...)`, `deleteDatabaseView(...)`

  * Update `listReminders()` to merge `reminder` blocks with `pages` that have `properties.due_date` (excluding completed statuses)

  * Helper `migrateKanbanBlockToDatabase(blockId, actor)` to convert an existing inline `kanban` block into a child database page with real item pages.

## Phase 3: REST API (`/api/v1/*`) & MCP Server (`src/lib/mcp.ts`)

* \[ \] **New REST endpoints:**

  * `GET / POST /api/v1/databases/[id]/items` — query filtered/sorted items or create a new item page with validated `properties`

  * `PATCH /api/v1/pages/[id]/properties` — partial property updates with actor attribution

  * `GET / POST /api/v1/databases/[id]/views` and `PATCH / DELETE /api/v1/databases/[id]/views/[viewId]`

  * `GET /api/v1/activity?entity_id=...` — recent human + AI agent changes

  * Update `src/app/api/v1/openapi.json/route.ts` with the new schemas and routes.

* \[ \] **New MCP tools (`src/lib/mcp.ts`):**

  * `query_database` (filter by status/priority/assignee/due_date, sort, limit)

  * `create_database_item` (create a row/card page with properties and optional initial blocks)

  * `update_item_properties` (atomic single-item property patch without rewriting a board)

  * `list_activity` (inspect recent agent/human mutations)

## Phase 4: Multi-View UI & Editor Ergonomics (`src/components/`)

* \[ \] **`src/components/DatabaseView.tsx`:**

  * View switcher tabs (`Table`, `Board`, `List`) + `+ New View`

  * Filter, Sort, and Group-By toolbar

  * **Table View:** Sticky title column + inline editors for `status`, `priority`, `select`, `multi_select`, `date`, `checkbox`, `url`, `number`, and `relation`

  * **Board View:** Group by any `status` or `select` property, native HTML5 drag-and-drop between columns (plus keyboard `←` / `→` fallback), click card to open full page

  * **List View:** Compact grouped rows sorted by `due_date` or `priority`.

* \[ \] **`src/components/PageEditor.tsx` & `src/components/WorkspaceShell.tsx`:**

  * Render a collapsible **Properties Header** at the top of any page whose parent has `is_database = true`

  * Add `/database` slash command in `src/components/SlashMenu.tsx`

  * Show `updated_by` + recent activity indicator in the page header

  * Subscribe to `database_views` in Realtime alongside `pages`, `blocks`, and `files`.

* \[ \] **`src/components/KanbanBlock.tsx`:**

  * Add inline tag editor input in the card edit form (tags are already validated/rendered) and native drag-and-drop between columns for legacy inline boards.

## Phase 5: Verification & Tests (`tests/`)

* \[ \] `tests/database-properties.test.ts` — schema validation, property coercion/rejection, partial property merge

* \[ \] `tests/database-query.test.ts` — filter/sort/group-by logic and unified reminders query

* \[ \] `tests/mcp-database.test.ts` — `query_database`, `create_database_item`, `update_item_properties`, and `activity_log` attribution

* \[ \] Run full verification before opening PR:

  ```
  npx tsc --noEmit
  npm test
  npm run build
  
  ```
