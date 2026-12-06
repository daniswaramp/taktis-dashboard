# Second Brain Workspace — Design Document

**Date:** 2026-12-06  
**Workspace:** `06. Pagination`  
**Mode:** Ponytail (full) — minimal, boring, native-first, zero unrequested abstractions.

---

## 1. Intent & Why

Build a private, Notion-style **second brain** for two people (the owner and a friend) plus the friend's AI agent, with **no block limits**, deployable on Vercel or Netlify and backed by Supabase.

The workspace replaces Notion's block limits and rigid integration friction with a single shared environment where both humans and the AI agent have full read/write/file access across notes, nested pages, Kanban boards, templates, reminders, and attached files.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Unlimited Pages & Blocks:** Nested page hierarchy (sidebar tree + inline sub-pages) with ordered, movable blocks and no artificial block caps.
- **Unified `/` Slash-Command UX:** Everything lives inside pages as blocks. Typing `/` opens a Notion-style command menu to insert text/formatting blocks, nested sub-pages (`/page`), inline Kanban boards (`/kanban`), dated reminders (`/reminder`), saved templates (`/template`), and file attachments (`/file`).
- **Multi-Page Creation:** Create nested sub-pages inline or in the sidebar, and create multi-page trees (pages + nested children + blocks) in a single API/MCP call.
- **Live Block-Level Collaboration:** Both humans edit in the same workspace with autosave and see each other's page, block, and Kanban updates live (sub-second push via Supabase Realtime).
- **Database-Linked File Management:** Upload, download, rename, replace, and delete files linked to pages/blocks in Postgres; edit text-based files (`.txt`, `.md`, `.json`, `.csv`, code) inline in the app and via API/MCP.
- **Full-Access Agent Interface (REST + MCP):** Both a clean JSON REST API (`/api/v1/*` + OpenAPI spec) and a stateless Streamable HTTP MCP endpoint (`/api/mcp`), backed by the exact same service functions and Bearer API keys.
- **Private & Deploy-Ready:** Locked down to the two human users (plus API keys for agents), deployable to Vercel or Netlify without extra infrastructure.

### Non-Goals (v1)
- Simultaneous character-by-character CRDT editing / live Google-Docs cursors (last-save-wins per block is accepted).
- Full Notion relational database engine (multi-view tables, formulas, cross-DB relations). Kanban is a self-contained JSON block.
- External reminder notifications (email, SMS, push) or outbound webhooks. Reminders are in-app and queryable via API/MCP.
- In-browser editing for binary file formats (PDF, DOCX, XLSX, images — those support upload, download, rename, and replace).
- Multi-tenant SaaS features, billing, public link sharing, or per-page permission matrices.

### Anti-Goals
- Separate WebSocket/CRDT servers, heavy editor frameworks that lock content into opaque binary blobs, or speculative abstractions ("for later").
- Second-class agent API: anything a human can create, read, update, move, or delete in the UI must be accessible via REST and MCP.

---

## 3. Constraints

- **Hosting:** Must run as a standard Next.js App Router app on **Vercel** or **Netlify** (stateless route handlers; no persistent WebSocket server hosted in Next.js).
- **Serverless Payload Limits:** Vercel/Netlify route handlers cap request bodies (~4.5–6 MB). Browser uploads should support direct upload to Supabase Storage via signed upload URLs so larger files work seamlessly; API/MCP supports direct upload for small files and a signed-URL flow for larger files.
- **Backend:** **Supabase** (Postgres, Auth, Storage, Realtime).
- **Security:**
  - Private workspace: public signups disabled in Supabase Auth (only the 2 workspace users are created/invited in Supabase), **plus** defense-in-depth via an `allowed_emails` Postgres table (seeded with the 2 emails) enforced in both Postgres RLS and Next.js server routes.
  - Agent endpoints (`/api/v1/*` and `/api/mcp`) authenticated via `Authorization: Bearer <api_key>`, verified against SHA-256 hashes stored in `api_keys`.
  - Input validation at every API/MCP trust boundary.
  - Row Level Security (RLS) enabled on all tables:
    - `pages`, `blocks`, `files`: `SELECT` allowed for `authenticated` users via a `SECURITY DEFINER` helper `is_allowed_user()` checking `lower(auth.jwt() ->> 'email')` against `allowed_emails` (enabling Supabase Realtime `postgres_changes` natively without exposing data to unauthorized accounts). All mutations go through Next.js server routes using the service role key after verifying session or API key.
    - `api_keys` and `allowed_emails`: RLS enabled with no client policies (service-role / `SECURITY DEFINER` helper only).

---

## 4. Approaches Considered

### Approach A: Next.js (App Router) + Supabase All-in-One *(Picked)*
- **How it works:** Next.js App Router for UI + REST API (`/api/v1/*`) + MCP endpoint (`/api/mcp`). Supabase provides Postgres (4 tables), Auth, Storage (for files), and Realtime (`postgres_changes`) for live block/page/Kanban updates.
- **Trade-off:** Uses Supabase's Auth, Storage, and Realtime SDKs rather than being 100% database-vendor-agnostic.
- **Why picked:** Eliminates separate WebSocket servers, custom auth boilerplate, and external blob stores; one free-tier backend handles Postgres, live sync, and file storage cleanly.

### Approach B: Next.js + Pure Postgres (Neon or Supabase DB only)
- **How it works:** Next.js + `pg` directly against Neon/Supabase Postgres, custom cookie/password auth, short polling for updates, and `bytea` (or Vercel Blob) for files.
- **Trade-off:** Portable to Neon with zero Supabase SDK lock-in, but requires owning auth, polling instead of push realtime, and bolting on an external blob store once files exceed a few megabytes.

---

## 5. Decisions & System Design

### User-Confirmed Decisions
1. **Stack:** Approach A — Next.js App Router + Supabase (Postgres, Auth, Storage, Realtime), deployable to Vercel or Netlify.
2. **Collaboration Model:** Live block-level sync (Postgres-first, autosave, Supabase Realtime push; last-save-wins if both edit the exact same block simultaneously).
3. **UX Paradigm:** Unified Notion-style pages + blocks with `/` slash commands (`/page`, `/kanban`, `/reminder`, `/template`, `/file`, and standard text/formatting blocks) rather than separate top-level app silos.
4. **Files:** Upload, download, and edit files linked to the database (pages/blocks).
5. **Agent Access:** Both REST API (`/api/v1/*`) and Streamable HTTP MCP endpoint (`/api/mcp`) with full workspace access.
6. **Engineering Style:** Ponytail (full) — minimal code, native HTML/platform features first, fewest files/dependencies needed.

### Proposed Defaults (Builder Calls — Override If Needed)

#### Data Model (5 Postgres Tables)
1. **`pages`**
   - `id` (uuid PK), `parent_id` (uuid nullable FK -> `pages.id` ON DELETE CASCADE)
   - `title` (text, default `'Untitled'`), `icon` (text nullable)
   - `is_template` (boolean, default `false`), `archived` (boolean, default `false`)
   - `position` (double precision, for cheap reordering)
   - `created_by` (text), `created_at` (timestamptz), `updated_at` (timestamptz)
2. **`blocks`**
   - `id` (uuid PK), `page_id` (uuid FK -> `pages.id` ON DELETE CASCADE)
   - `type` (text), `position` (double precision)
   - `content` (jsonb, default `'{}'`)
   - `created_at` (timestamptz), `updated_at` (timestamptz)
   - Index on `(page_id, position)` and `(type)` for fast page rendering and reminder queries.
3. **`files`**
   - `id` (uuid PK), `page_id` (uuid nullable FK -> `pages.id` ON DELETE SET NULL), `block_id` (uuid nullable FK -> `blocks.id` ON DELETE SET NULL)
   - `name` (text), `mime_type` (text), `size_bytes` (bigint), `storage_path` (text unique)
   - `created_by` (text), `created_at` (timestamptz), `updated_at` (timestamptz)
4. **`api_keys`**
   - `id` (uuid PK), `name` (text), `key_prefix` (text), `key_hash` (text unique)
   - `created_by` (text), `last_used_at` (timestamptz nullable), `created_at` (timestamptz)
5. **`allowed_emails`** *(builder call for RLS + Realtime safety)*
   - `email` (text PK, lowercase) — checked by `SELECT` RLS policies on `pages`, `blocks`, `files` so browser `postgres_changes` subscriptions work natively while blocking any unlisted account.

#### Block Types (`blocks.type` + `content` JSONB)
- **Text & structure:** `paragraph`, `heading_1`, `heading_2`, `heading_3`, `bullet_list`, `numbered_list`, `quote`, `callout` (`{ text, icon }`), `code` (`{ text, language }`), `todo` (`{ text, checked }`), `toggle` (`{ title, body, open }`), `divider` (`{}`).
- **`child_page`:** `{ child_page_id }` — inserting `/page` creates a new row in `pages` with `parent_id = currentPageId` and inserts a `child_page` block linking to it.
- **`kanban`:** `{ title, columns: [{ id, title, cards: [{ id, title, description, tags, due_date }] }] }` — inline board right inside the page (add/edit/delete columns & cards, move cards across columns).
- **`reminder`:** `{ title, due_at, completed, note }` — inline reminder block using native `<input type="datetime-local">` and checkbox; also aggregated in a sidebar **Reminders** drawer/view.
- **`file`:** `{ file_id }` — linked to `files.id`; displays name, size, download button, inline edit button (for text/code/markdown/json/csv), replace-file upload, rename, and delete.

#### Templates
- Any page can be toggled as a template (`is_template = true`) or created in a **Templates** section of the sidebar.
- Typing `/template` inside a page opens a picker; selecting one clones that template's blocks into the current page at the cursor position. Users can also create a new page from a template.

#### File Upload, Download & Edit
- Stored in a private Supabase Storage bucket (`workspace-files`), metadata tracked in `files`.
- **Upload:** Via `/file` block, drag-and-drop onto a page, or the Files panel; also via REST/MCP.
- **Download:** Authenticated stream or short-lived signed URL via `/api/v1/files/[id]/download`.
- **Edit:**
  - Any file: rename (`name`) or replace binary contents.
  - Text-like files (`text/*`, `application/json`, `.md`, `.csv`, `.ts`, `.js`, `.py`, `.yml`, `.sql`, etc.): open an inline modal/drawer with a native `<textarea>` to edit and save directly back to Supabase Storage (updating `size_bytes` and `updated_at`).

#### Shared Service Layer + REST API + MCP
All workspace mutations and queries live in a single thin server-side service layer (`src/lib/workspace.ts` + `src/lib/files.ts`) shared by the UI routes, REST API, and MCP endpoint.

- **REST API (`/api/v1/*`, Bearer API key or logged-in session):**
  - `GET/POST /api/v1/pages`, `GET/PATCH/DELETE /api/v1/pages/[id]` (returns page + ordered blocks + linked files)
  - `POST /api/v1/pages/bulk` (creates a nested tree of pages and their blocks in one request)
  - `GET/POST /api/v1/pages/[id]/blocks`, `PATCH/DELETE /api/v1/blocks/[id]`, `POST /api/v1/pages/[id]/blocks/reorder`
  - `GET/POST /api/v1/files`, `GET/PATCH/DELETE /api/v1/files/[id]`, `GET /api/v1/files/[id]/download`, `POST /api/v1/files/upload-url`
  - `GET /api/v1/reminders` (filter by `completed`, `before`, `after`)
  - `GET /api/v1/templates`, `POST /api/v1/templates/[id]/apply`
  - `GET /api/v1/search?q=...` (searches page titles, block JSON text, and file names)
  - `GET /api/v1/openapi.json` (machine-readable API schema)
- **MCP Endpoint (`/api/mcp`, stateless Streamable HTTP JSON-RPC 2.0, Bearer API key):**
  - Tools: `list_pages`, `get_page`, `create_page`, `create_pages_bulk`, `update_page`, `delete_page`, `add_blocks`, `update_block`, `delete_block`, `reorder_blocks`, `search_workspace`, `list_reminders`, `list_templates`, `apply_template`, `list_files`, `create_or_upload_file`, `read_file`, `edit_file`, `delete_file`.

---

## 6. What's Left to the Builder

- Exact Next.js + Tailwind setup, folder layout, and component structure.
- SQL migration script (`supabase/schema.sql`) + setup instructions in `README.md` (creating the Supabase bucket, enabling Realtime on `pages` and `blocks`, setting env vars for Vercel/Netlify).
- Keyboard ergonomics in the block editor (Enter to split/add block, Backspace on empty block to delete, Up/Down arrow navigation, `/` menu filtering & selection, simple move up/down or drag-to-reorder).
- Notion-like visual styling (clean light mode default, restrained monochrome surfaces, crisp typography, responsive layout).
- Minimal smoke/verification tests covering the core service functions, auth/API-key guard, and MCP JSON-RPC dispatch.
