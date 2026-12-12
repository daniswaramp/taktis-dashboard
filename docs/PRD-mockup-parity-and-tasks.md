# PRD: Taktis Workspace — Full Mockup Parity & Global Kanban/Calendar (`Tasks`)

**Date:** 2026-12-12  
**Branch:** `main`  
**References:**
- `docs/handoff/mockups/mockup-1-shell.png` & `.html`
- `docs/handoff/mockups/mockup-2-header.png` & `.html`
- `docs/handoff/mockups/mockup-3-editor.png` & `.html`

---

## 1. Product Goal & Scope

Achieve full visual and functional parity with all three approved Taktis Workspace mockups (`mockup-1-shell`, `mockup-2-header`, `mockup-3-editor`) while adding a permanent, workspace-wide **Kanban & Calendar (`Tasks`)** task tracker pinned in the left sidebar.

### Core Principle for Global Tasks
Tasks in the global **Tasks** tracker must live in a dedicated database table (`public.workspace_tasks`) independent of `pages` and `blocks`. Trashing or deleting any workspace page must **never** delete or hide tasks—any optional link to a page (`linked_page_id`) cleanly nulls out (`on delete set null`).

---

## 2. Feature Specifications

### 2.1 Global Task Tracker (`Tasks`: Merged Kanban + Calendar)
- **Sidebar Placement:** Pinned top-level navigation item **Tasks** directly beneath **Home** alongside `Search`, `Home`, `Inbox`, and `Settings`.
- **Database (`public.workspace_tasks`):**
  - `id uuid primary key default gen_random_uuid()`
  - `title text not null`
  - `description text not null default ''`
  - `status text not null default 'todo'` (`'todo' | 'in_progress' | 'review' | 'done'`)
  - `priority text not null default 'medium'` (`'low' | 'medium' | 'high' | 'urgent'`)
  - `assignee_email text null`
  - `start_date date null`
  - `due_date date null`
  - `position double precision not null default 0`
  - `tags jsonb not null default '[]'::jsonb`
  - `linked_page_id uuid null references public.pages(id) on delete set null`
  - `created_by text`, `updated_by text`, `created_at timestamptz`, `updated_at timestamptz`
- **Views (`TasksView`):**
  - **Board (Kanban):** 4 columns (`To Do`, `In Progress`, `Review`, `Done`) with card counts, HTML5 drag-and-drop across columns, inline quick-add per column, priority pill, due date chip (highlighting overdue items), assignee badge, tags, and clickable linked-page chip.
  - **Calendar:** Month and Week toggle, Prev / Today / Next navigation, 7-column grid plotting tasks by `due_date` (or `start_date`), `+` button on day hover to create a task with that date prefilled, click any task pill to edit.
  - **Split:** Side-by-side Board + Calendar in a single unified view.
  - **Filters & Drawer:** Search input, priority & assignee filter pills, `+ New task` action, and slide-over Task Detail Drawer for editing all fields + delete.
- **API & MCP:**
  - REST: `GET/POST /api/v1/tasks`, `PATCH/DELETE /api/v1/tasks/[id]`, documented in `/api/v1/openapi.json`.
  - Additive MCP tools: `list_tasks`, `create_task`, `update_task`, `delete_task` (on `/api/mcp`, `/mcp`, `/api/mcp/gemini`).

### 2.2 Mockup 2 Parity (Page Header, Cover, Backlinks, Comments & `···` Menu)
- **Cover Banner (`PageCover`):** `240px–270px` height (`sm:h-[270px]`), Taktis navy-to-teal wave SVG preset as default, `Change cover` (Gallery, Upload, Link, Remove) & `Reposition` pill on hover.
- **Header & Content Column:** `max-w-[708px]` centered column (unless `Full width` is enabled), `78px` icon overlapping cover (`-mt-[42px]`), hover action row above title (`Add icon`, `Add cover`, `Add comment`), `40px` bold title, and expandable `↗ N backlinks` bar beneath the title.
- **TopBar & `···` Page Menu (`264px`):**
  - Comments button (`MessageSquare` with open count badge) next to `Share`.
  - Font cards: `Ag Default`, `Ag Serif`, `Ag Mono`.
  - Actions: `Copy link (⌘L)`, `Duplicate (⌘D)`, `Move to (⌘⇧P)` with page picker, `Move to Trash`.
  - Toggles: `Small text`, `Full width`, `Lock page`.
  - `Export` (Markdown `.md` file download).
  - Footer: live `Word count` + `Last edited by ...` timestamp.
- **Comments (`public.page_comments` + `CommentsDrawer`):**
  - `id`, `page_id` (cascade), `block_id` (optional), `author_email`, `body`, `resolved_at`, `created_at`.
  - REST: `GET/POST /api/v1/pages/[id]/comments`, `PATCH/DELETE /api/v1/comments/[id]`.
  - Additive MCP tools: `list_comments`, `create_comment`, `resolve_comment`, `delete_comment`.
  - Slide-over `CommentsDrawer` with open/resolved filter, composer, resolve/reopen, and delete.

### 2.3 Mockup 3 Parity (Rich Text Editor, `@` Mentions, Simple Table, Bubble Toolbar)
- **Bubble Toolbar:** `Text ⌄`, `Link`, `B`, `I`, `U`, `S`, `<>`, `A` color, `Comment` (`MessageCircle`), and `@` Mention (`AtSign`).
- **Inline `@` Mentions:** Triggered by `@` or the Bubble Toolbar `@` button. Shows **People** (from `allowed_emails`), **Dates** (`Today`, `Tomorrow`, `Next week`, or custom date picker), and **Pages** (from workspace pages). Inserts clean styled `.chip` inline links (`mailto:`/`#date:`/`#page:`) that round-trip losslessly through `blockDoc.ts` (`content.text` + `rich_text`).
- **Simple `Table` Block:** Added `'table'` to `BLOCK_TYPES` (`rows: string[][]`, `has_header: boolean`), included in `SLASH_ITEMS` under `Basic blocks`, and rendered as an interactive editable table in `AtomBlockView.tsx` with cell editing, add/remove rows, and add/remove columns.
- **Slash Menu (`324px`):** Grouped into `Basic blocks` (including `Table`), `Database`, and `Embeds`.

---

## 3. Compatibility & Verification Gates

1. **Design Tokens Only:** Zero raw Tailwind palette classes or arbitrary hex literals in `.tsx` under `src/components` and `src/app` (`tests/design-tokens.test.ts`).
2. **MCP Backwards Compatibility:** Pre-existing 29 MCP tools retain exact `inputSchema.properties` and `required` fields (`tests/mcp.test.ts`, `tests/trash.test.ts`, `tests/nesting-favorites.test.ts`). All new MCP object properties specify non-empty `properties` for Gemini compatibility (`tests/mcp-database.test.ts`).
3. **Idempotent Schema:** All statements in `supabase/schema.sql` use `if not exists`, `drop ... if exists`, or `create or replace`.
4. **Verification Gates:** `npx tsc --noEmit`, `npm test`, dummy-env `npm run build`, Playwright/browser light & dark visual inspection, live Supabase migration, and Vercel production deploy (`READY`).
