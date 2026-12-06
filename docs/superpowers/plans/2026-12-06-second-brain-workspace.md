# Second Brain Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a private, Notion-style second brain web app with unlimited nested pages/blocks, `/` slash commands (`/page`, `/kanban`, `/reminder`, `/template`, `/file`), live block-level sync, database-linked file upload/download/editing, and a full-access Agent REST API + Streamable HTTP MCP server.

**Architecture:** A single Next.js App Router app (deployable to Vercel or Netlify) backed by Supabase (Postgres, Auth, Storage, Realtime). All mutations and queries route through two thin server-side service modules (`src/lib/workspace.ts` and `src/lib/files.ts`) shared by the UI routes, `/api/v1/*` REST API, and `/api/mcp` JSON-RPC endpoint, authenticated via Supabase session (gated by `allowed_emails`) or SHA-256-hashed Bearer API keys.

**Tech Stack:** Next.js (App Router, TypeScript), Tailwind CSS, `@supabase/supabase-js`, `@supabase/ssr`, Node 24 native test runner (`node --test`).

**Spec:** [docs/superpowers/specs/2026-12-06-second-brain-workspace-design.md](file:///c:/Users/Safitri/Documents/1.%20Project%20Danis/06.%20Pagination/docs/superpowers/specs/2026-12-06-second-brain-workspace-design.md)

## Global Constraints

- **Ponytail (full):** Minimal dependencies, native HTML/platform features first (`<input type="datetime-local">`, `<textarea>`, `<input type="file">`), no CRDT libraries, no ORM, no unrequested abstractions.
- **Hosting:** Stateless Next.js App Router route handlers deployable to Vercel or Netlify (no persistent WebSocket server in Next.js).
- **Serverless body limit:** Browser uploads use Supabase Storage signed upload URLs (`POST /api/v1/files/upload-url` + finalize) to bypass Vercel/Netlify's ~4.5 MB limit; API/MCP supports direct upload for small files and signed URLs for larger ones.
- **Security:** Public signups disabled in Supabase Auth; `allowed_emails` table enforced in Postgres RLS (via `SECURITY DEFINER` `is_allowed_user()`) and Next.js server routes; `api_keys` and `allowed_emails` have RLS enabled with zero client policies; API keys stored only as SHA-256 hashes.
- **Node/Test runtime:** Node 24 (`node --test` on TypeScript test files; keep relative imports inside `src/lib/*` so tests run with zero test-framework dependencies).

## Review Focus

1. **Unlisted authenticated user bypass:** A valid Supabase Auth JWT whose email is not in `allowed_emails` must receive `403` from `requireAuth()` and `0` rows from Postgres RLS. (Pinned in Task 2)
2. **Cyclic page hierarchy:** Updating a page's `parent_id` to itself or one of its own descendants must fail with a `400` error instead of looping the sidebar tree. (Pinned in Task 3)
3. **Path traversal / unsafe filenames:** Uploading or renaming a file with `../`, slashes, or empty names must sanitize the filename and always store under `<uuid>/<safe-name>`. (Pinned in Task 4)
4. **Text-editing a binary file:** Attempting inline `text_content` edit on a non-text file (e.g., `application/pdf`, `image/png`) must return a `400` error instead of corrupting the blob. (Pinned in Task 4)
5. **Malformed MCP JSON-RPC / unknown tool:** Invalid JSON-RPC requests or unknown MCP tools must return spec-compliant JSON-RPC error codes (`-32600`, `-32601`, `-32602`) without unhandled 500s. (Pinned in Task 6)

---

## File Structure

- **Project & DB:**
  - `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `.env.example`, `.gitignore` — Next.js + Tailwind scaffold
  - `supabase/schema.sql` — 5 tables (`pages`, `blocks`, `files`, `api_keys`, `allowed_emails`), indexes, `is_allowed_user()`, RLS policies, Realtime publication, private `workspace-files` bucket
- **Core Backend (`src/lib/`):**
  - `src/lib/types.ts` — domain types, `HttpError`, `validateBlockContent`, `isTextEditableFile`, `sanitizeFilename`
  - `src/lib/supabase.ts` — `getServiceClient()`, `getSessionClient()`, `getBrowserClient()`
  - `src/lib/auth.ts` — `hashApiKey`, `generateApiKey`, `authenticateRequest`, `requireAuth`, `requireSessionAuth`, `jsonError`
  - `src/lib/workspace.ts` — page, bulk-page, block, template, reminder, and search DB operations
  - `src/lib/files.ts` — file metadata + Supabase Storage upload/signed-URL/download/text-edit/replace/delete operations
  - `src/lib/mcp.ts` — stateless Streamable HTTP JSON-RPC 2.0 MCP tool registry & dispatcher
- **API Routes (`src/app/api/`):**
  - `src/app/api/v1/pages/route.ts`, `src/app/api/v1/pages/bulk/route.ts`, `src/app/api/v1/pages/[id]/route.ts`
  - `src/app/api/v1/pages/[id]/blocks/route.ts`, `src/app/api/v1/pages/[id]/blocks/reorder/route.ts`, `src/app/api/v1/blocks/[id]/route.ts`
  - `src/app/api/v1/files/route.ts`, `src/app/api/v1/files/upload-url/route.ts`, `src/app/api/v1/files/[id]/route.ts`, `src/app/api/v1/files/[id]/download/route.ts`
  - `src/app/api/v1/reminders/route.ts`, `src/app/api/v1/templates/route.ts`, `src/app/api/v1/templates/[id]/apply/route.ts`, `src/app/api/v1/search/route.ts`
  - `src/app/api/v1/keys/route.ts`, `src/app/api/v1/keys/[id]/route.ts`, `src/app/api/v1/openapi.json/route.ts`
  - `src/app/api/mcp/route.ts`
- **UI (`src/app/` & `src/components/`):**
  - `src/app/layout.tsx`, `src/app/globals.css`, `src/app/login/page.tsx`, `src/app/page.tsx`
  - `src/components/WorkspaceShell.tsx` — sidebar tree, search, Reminders drawer, Templates list, Files drawer, API Keys modal, Realtime sync
  - `src/components/PageEditor.tsx` — Notion-style block list, autosave, keyboard nav, drag-drop file upload
  - `src/components/SlashMenu.tsx` — filterable `/` command menu
  - `src/components/KanbanBlock.tsx` — inline columns/cards board
  - `src/components/FileBlock.tsx` — inline file card + native `<textarea>` text editor modal + replace/rename/download
- **Tests & Docs:**
  - `tests/types-and-validation.test.ts`, `tests/auth.test.ts`, `tests/workspace-service.test.ts`, `tests/files-service.test.ts`, `tests/mcp.test.ts`
  - `README.md`

---

### Task 1: Project Scaffold & Supabase Schema

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `.env.example`, `.gitignore`
- Create: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx` (minimal placeholder)
- Create: `supabase/schema.sql`

**Interfaces:**
- Produces: runnable Next.js App Router project (`npm run dev`, `npm run build`, `npm test` via `node --test tests/*.test.ts`) and complete idempotent Postgres schema in `supabase/schema.sql`.

- [ ] **Step 1: Initialize git repo and Next.js + Tailwind + Supabase dependencies**

Create `package.json` with scripts (`dev`, `build`, `start`, `test: "node --test tests/*.test.ts"`) and dependencies: `next`, `react`, `react-dom`, `@supabase/supabase-js`, `@supabase/ssr`; devDependencies: `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `tailwindcss`, `@tailwindcss/postcss`. Create `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `.gitignore`, `.env.example` (listing `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_EMAILS`), and minimal `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`. Run `npm install`.

- [ ] **Step 2: Write `supabase/schema.sql`**

Include idempotent SQL (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS` before `CREATE POLICY`):
- Tables: `pages`, `blocks`, `files`, `api_keys`, `allowed_emails` matching Section 5 of the spec.
- Indexes: `blocks_page_pos_idx` on `blocks(page_id, position)`, `blocks_type_idx` on `blocks(type)`, `pages_parent_pos_idx` on `pages(parent_id, position)`, `files_page_idx` on `files(page_id)`.
- `updated_at` trigger function applied to `pages`, `blocks`, `files`.
- `is_allowed_user()` `SECURITY DEFINER` function checking `EXISTS (SELECT 1 FROM public.allowed_emails WHERE email = lower(coalesce(auth.jwt() ->> 'email', '')))`.
- RLS enabled on all 5 tables; `SELECT` policy using `is_allowed_user()` on `pages`, `blocks`, `files`; zero client policies on `api_keys` and `allowed_emails`.
- Add `pages`, `blocks`, `files` to `supabase_realtime` publication.
- Insert private bucket `workspace-files` into `storage.buckets` (`ON CONFLICT DO NOTHING`).

- [ ] **Step 3: Verify scaffold builds cleanly**

Run: `npm run build`
Expected: Next.js production build exits 0 with zero TypeScript or bundler errors.

- [ ] **Step 4: Commit**

```bash
git init
git add package.json package-lock.json tsconfig.json next.config.ts postcss.config.mjs .env.example .gitignore src/app supabase/schema.sql
git commit -m "chore: scaffold Next.js app and Supabase schema"
```

---

### Task 2: Domain Types, Validation & Auth Layer

**Files:**
- Create: `src/lib/types.ts`
- Create: `src/lib/supabase.ts`
- Create: `src/lib/auth.ts`
- Test: `tests/types-and-validation.test.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Produces in `src/lib/types.ts`:
  - `BLOCK_TYPES` (`'paragraph' | 'heading_1' | 'heading_2' | 'heading_3' | 'bullet_list' | 'numbered_list' | 'todo' | 'toggle' | 'quote' | 'callout' | 'code' | 'divider' | 'child_page' | 'kanban' | 'reminder' | 'file'`)
  - `Page`, `Block`, `KanbanColumn`, `KanbanCard`, `KanbanContent`, `ReminderContent`, `FileRecord`, `ApiKeyRecord`, `BulkPageInput`, `AuthContext`
  - `class HttpError extends Error { status: number; code?: string }`
  - `validateBlockContent(type: BlockType, content: unknown): Record<string, unknown>`
  - `isTextEditableFile(name: string, mimeType: string): boolean`
  - `sanitizeFilename(name: string): string`
- Produces in `src/lib/supabase.ts`:
  - `getServiceClient(): SupabaseClient`
  - `getSessionClient(): Promise<SupabaseClient>`
  - `getBrowserClient(): SupabaseClient`
- Produces in `src/lib/auth.ts`:
  - `hashApiKey(raw: string): string`
  - `generateApiKey(): { raw: string; prefix: string; hash: string }` (prefix `sb_`)
  - `authenticateRequest(req: Request, deps?: AuthDeps): Promise<AuthContext>`
  - `requireAuth(req: Request): Promise<AuthContext>` (throws `HttpError(401 | 403)`)
  - `requireSessionAuth(req: Request): Promise<AuthContext>` (human session only; rejects Bearer keys with `403`)
  - `jsonError(err: unknown): Response`

- [ ] **Step 1: Write failing tests in `tests/types-and-validation.test.ts` and `tests/auth.test.ts`**

`tests/types-and-validation.test.ts` asserts:
- `sanitizeFilename('../../etc/passwd')` returns `'passwd'`; `sanitizeFilename('   ')` returns `'untitled'`; `sanitizeFilename('notes 2026.md')` returns `'notes 2026.md'`.
- `isTextEditableFile('notes.md', 'text/markdown') === true`, `isTextEditableFile('data.json', 'application/json') === true`, `isTextEditableFile('doc.pdf', 'application/pdf') === false`, `isTextEditableFile('pic.png', 'image/png') === false`.
- `validateBlockContent('kanban', { title: 'Sprint', columns: [] })` succeeds; `validateBlockContent('unknown_type' as any, {})` throws `HttpError` with `status === 400`; `validateBlockContent('reminder', { title: 'Pay bill', due_at: '2026-12-10T10:00:00Z' })` normalizes `completed: false`.

`tests/auth.test.ts` asserts:
- `generateApiKey()` produces `raw` starting with `'sb_'`, `prefix === raw.slice(0, 10)`, and `hashApiKey(raw) === hash`.
- `authenticateRequest` with valid `Authorization: Bearer sb_...` returns `{ kind: 'api_key', actor: ... }`.
- `authenticateRequest` with invalid Bearer token throws `HttpError` `401`.
- **(Review Focus #1)** `authenticateRequest` with a valid Supabase session whose email is NOT in `allowed_emails` throws `HttpError` `403`.
- `authenticateRequest` with a valid Supabase session whose email IS in `allowed_emails` (case-insensitive) returns `{ kind: 'user', actor: email }`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/types-and-validation.test.ts tests/auth.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/lib/types.ts`, `src/lib/supabase.ts`, `src/lib/auth.ts`**

Use Node `crypto.createHash('sha256')` and `crypto.randomBytes(24).toString('hex')` for API keys. Inject optional `deps` in `authenticateRequest` (defaulting to Supabase clients) so unit tests run cleanly without live network calls.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/types-and-validation.test.ts tests/auth.test.ts`
Expected: PASS (all assertions green).

- [ ] **Step 5: Commit**

```bash
git add src/lib/types.ts src/lib/supabase.ts src/lib/auth.ts tests/types-and-validation.test.ts tests/auth.test.ts
git commit -m "feat: add domain types, validation helpers, and auth layer"
```

---

### Task 3: Shared Workspace Service (Pages, Bulk Tree, Blocks, Templates, Reminders, Search)

**Files:**
- Create: `src/lib/workspace.ts`
- Test: `tests/workspace-service.test.ts`

**Interfaces:**
- Consumes: `src/lib/types.ts`, `src/lib/supabase.ts` (`getServiceClient`)
- Produces in `src/lib/workspace.ts` (all accept an optional `db` Supabase client override for testing):
  - `listPages(opts?: { includeArchived?: boolean; onlyTemplates?: boolean }, db?): Promise<Page[]>`
  - `getPageWithBlocks(pageId: string, db?): Promise<{ page: Page; blocks: Block[]; files: FileRecord[] }>`
  - `createPage(input: { title?: string; parent_id?: string | null; icon?: string | null; is_template?: boolean; actor: string }, db?): Promise<Page>`
  - `createPagesBulk(items: BulkPageInput[], actor: string, db?): Promise<{ pages: Page[]; blocksCreated: number }>` (recursive nested tree: each item supports `title`, `icon`, `parent_id`, `is_template`, `blocks`, `children`)
  - `updatePage(pageId: string, patch: { title?: string; icon?: string | null; parent_id?: string | null; is_template?: boolean; archived?: boolean; position?: number }, db?): Promise<Page>`
  - `deletePage(pageId: string, db?): Promise<void>`
  - `listBlocks(pageId: string, db?): Promise<Block[]>`
  - `addBlocks(pageId: string, blocks: Array<{ type: BlockType; content?: unknown; position?: number }>, actor: string, db?): Promise<Block[]>` (when `type === 'child_page'` and `content.child_page_id` is omitted, automatically creates the child page first and stores its ID)
  - `updateBlock(blockId: string, patch: { type?: BlockType; content?: unknown; position?: number }, db?): Promise<Block>`
  - `deleteBlock(blockId: string, db?): Promise<void>`
  - `reorderBlocks(pageId: string, orderedBlockIds: string[], db?): Promise<Block[]>`
  - `applyTemplate(templateId: string, target: { page_id?: string; parent_id?: string | null; title?: string; actor: string }, db?): Promise<{ page: Page; blocks: Block[] }>`
  - `listReminders(opts?: { completed?: boolean; before?: string; after?: string }, db?): Promise<Array<{ block_id: string; page_id: string; page_title: string; content: ReminderContent }>>`
  - `searchWorkspace(query: string, db?): Promise<{ pages: Page[]; blocks: Block[]; files: FileRecord[] }>`

- [ ] **Step 1: Write failing tests in `tests/workspace-service.test.ts`**

Use a minimal in-memory fake Supabase query builder (local to the test file, ~50 lines) to assert:
- `createPagesBulk` with a 2-level nested tree (`parent` -> `children` + `blocks`) creates all pages with matching `parent_id` links and ordered blocks.
- `createPagesBulk` with empty array or missing title throws `HttpError(400)`.
- **(Review Focus #2)** `updatePage(a.id, { parent_id: a.id })` and `updatePage(a.id, { parent_id: childOfA.id })` both throw `HttpError(400)` preventing cycles.
- `addBlocks` with `type: 'child_page'` auto-creates a child page and sets `content.child_page_id`.
- `applyTemplate` clones all blocks from a template page into an existing target page (or creates a new page when `page_id` is omitted).
- `listReminders({ completed: false })` filters out completed reminders and sorts by `due_at` ascending.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/workspace-service.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/lib/workspace.ts`**

Validate all block payloads via `validateBlockContent`. Before applying a `parent_id` change in `updatePage`, walk ancestors from `patch.parent_id` to root and throw `HttpError(400, 'Cyclic parent_id')` if `pageId` is encountered.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/workspace-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/workspace.ts tests/workspace-service.test.ts
git commit -m "feat: implement shared workspace service for pages, blocks, templates, reminders, and search"
```

---

### Task 4: Database-Linked File Service

**Files:**
- Create: `src/lib/files.ts`
- Test: `tests/files-service.test.ts`

**Interfaces:**
- Consumes: `src/lib/types.ts` (`sanitizeFilename`, `isTextEditableFile`, `HttpError`), `src/lib/supabase.ts` (`getServiceClient`)
- Produces in `src/lib/files.ts` (bucket constant `FILES_BUCKET = 'workspace-files'`, optional `db` override):
  - `listFiles(opts?: { page_id?: string }, db?): Promise<FileRecord[]>`
  - `getFileMeta(fileId: string, db?): Promise<FileRecord>`
  - `createSignedUploadUrl(input: { name: string; mime_type: string; page_id?: string | null }, db?): Promise<{ storage_path: string; signed_url: string; token: string; safe_name: string }>`
  - `finalizeUploadedFile(input: { storage_path: string; name: string; mime_type: string; size_bytes: number; page_id?: string | null; block_id?: string | null; actor: string }, db?): Promise<FileRecord>`
  - `uploadFileBuffer(input: { name: string; mime_type: string; buffer: Buffer; page_id?: string | null; block_id?: string | null; actor: string }, db?): Promise<FileRecord>`
  - `downloadFileBuffer(fileId: string, db?): Promise<{ meta: FileRecord; buffer: Buffer }>`
  - `editFile(fileId: string, patch: { name?: string; text_content?: string; buffer?: Buffer; mime_type?: string }, db?): Promise<FileRecord>`
  - `deleteFile(fileId: string, db?): Promise<void>` (removes object from Storage and deletes DB row)

- [ ] **Step 1: Write failing tests in `tests/files-service.test.ts`**

Using a tiny in-memory fake Supabase Storage + DB mock, assert:
- **(Review Focus #3)** `uploadFileBuffer({ name: '../../secret.txt', ... })` stores under `<uuid>/secret.txt` (never contains `..`) and persists `name: 'secret.txt'`.
- `editFile(textFileId, { text_content: 'updated line' })` overwrites the Storage object and updates `size_bytes` to `Buffer.byteLength('updated line')`.
- **(Review Focus #4)** `editFile(pdfFileId, { text_content: 'corrupt' })` throws `HttpError(400)` without touching Storage.
- `editFile(pdfFileId, { name: 'renamed.pdf' })` and `editFile(pdfFileId, { buffer: Buffer.from('...'), mime_type: 'application/pdf' })` succeed.
- `deleteFile(fileId)` removes both the Storage object and the `files` row.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/files-service.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/lib/files.ts`**

Generate `storage_path` via `${crypto.randomUUID()}/${sanitizeFilename(name)}`. On `editFile` with `text_content`, check `isTextEditableFile(existing.name, existing.mime_type)` and throw `HttpError(400, 'File is not text-editable; use binary replace instead')` if false.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/files-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/files.ts tests/files-service.test.ts
git commit -m "feat: implement database-linked file upload, download, and edit service"
```

---

### Task 5: REST API (`/api/v1/*` + OpenAPI) & API Keys Endpoints

**Files:**
- Create: `src/app/api/v1/pages/route.ts`
- Create: `src/app/api/v1/pages/bulk/route.ts`
- Create: `src/app/api/v1/pages/[id]/route.ts`
- Create: `src/app/api/v1/pages/[id]/blocks/route.ts`
- Create: `src/app/api/v1/pages/[id]/blocks/reorder/route.ts`
- Create: `src/app/api/v1/blocks/[id]/route.ts`
- Create: `src/app/api/v1/files/route.ts`
- Create: `src/app/api/v1/files/upload-url/route.ts`
- Create: `src/app/api/v1/files/[id]/route.ts`
- Create: `src/app/api/v1/files/[id]/download/route.ts`
- Create: `src/app/api/v1/reminders/route.ts`
- Create: `src/app/api/v1/templates/route.ts`
- Create: `src/app/api/v1/templates/[id]/apply/route.ts`
- Create: `src/app/api/v1/search/route.ts`
- Create: `src/app/api/v1/keys/route.ts`
- Create: `src/app/api/v1/keys/[id]/route.ts`
- Create: `src/app/api/v1/openapi.json/route.ts`

**Interfaces:**
- Consumes: `src/lib/auth.ts` (`requireAuth`, `requireSessionAuth`, `generateApiKey`, `jsonError`), `src/lib/workspace.ts`, `src/lib/files.ts`
- Produces: Complete REST API surface matching Section 5 of the spec, plus `/api/v1/keys` (session-only key management) and `/api/v1/openapi.json` (OpenAPI 3.1 JSON describing all endpoints and Bearer auth).

- [ ] **Step 1: Implement Pages, Blocks, Templates, Reminders, and Search routes**

Each route handler: `try { const auth = await requireAuth(req); ... return NextResponse.json(...); } catch (err) { return jsonError(err); }`. Keep handlers thin (10–25 lines each).

- [ ] **Step 2: Implement Files routes (`route.ts`, `upload-url`, `[id]`, `[id]/download`)**

- `POST /api/v1/files`: accepts `multipart/form-data` (`file`, optional `page_id`, `block_id`) OR `application/json` (either `{ finalize: true, storage_path, name, mime_type, size_bytes, page_id, block_id }` after signed upload, OR `{ name, text_content, mime_type?, page_id?, block_id? }` for direct text file creation).
- `GET /api/v1/files/[id]`: returns metadata + `text_content` when `?include_text=true` and file is text-editable.
- `PATCH /api/v1/files/[id]`: accepts JSON (`{ name?, text_content? }`) or `multipart/form-data` (`file`, `name?`) to replace binary contents.
- `GET /api/v1/files/[id]/download`: streams file bytes with `Content-Type` and `Content-Disposition: attachment; filename="..."`.

- [ ] **Step 3: Implement API Keys routes (`/api/v1/keys`, `/api/v1/keys/[id]`) and `/api/v1/openapi.json`**

`/api/v1/keys` uses `requireSessionAuth(req)` (never exposes `key_hash`; returns `raw` key once on `POST`). `/api/v1/openapi.json` returns static OpenAPI 3.1 JSON (no auth required so agents can discover the schema).

- [ ] **Step 4: Verify Next.js TypeScript compilation & build**

Run: `npm run build`
Expected: Build exits 0; all `/api/v1/*` routes appear in the Next.js route manifest.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/v1
git commit -m "feat: add REST API v1 endpoints, key management, and OpenAPI spec"
```

---

### Task 6: Stateless Streamable HTTP MCP Server (`/api/mcp`)

**Files:**
- Create: `src/lib/mcp.ts`
- Create: `src/app/api/mcp/route.ts`
- Test: `tests/mcp.test.ts`

**Interfaces:**
- Consumes: `src/lib/auth.ts`, `src/lib/workspace.ts`, `src/lib/files.ts`
- Produces in `src/lib/mcp.ts`:
  - `MCP_TOOLS`: array of 19 tool definitions (`name`, `description`, `inputSchema`) covering `list_pages`, `get_page`, `create_page`, `create_pages_bulk`, `update_page`, `delete_page`, `add_blocks`, `update_block`, `delete_block`, `reorder_blocks`, `search_workspace`, `list_reminders`, `list_templates`, `apply_template`, `list_files`, `create_or_upload_file`, `read_file`, `edit_file`, `delete_file`.
  - `handleMcpRequest(payload: unknown, auth: AuthContext, services?: McpServices): Promise<JsonRpcResponse | null>`
- Produces in `src/app/api/mcp/route.ts`:
  - `POST /api/mcp`: verifies `requireAuth(req)`, calls `handleMcpRequest`, returns `application/json` (or `202` for notifications).
  - `GET /api/mcp`: returns `405` with JSON info noting stateless `POST` Streamable HTTP transport.

- [ ] **Step 1: Write failing tests in `tests/mcp.test.ts`**

Assert:
- `initialize` returns `protocolVersion: '2025-03-26'`, `capabilities: { tools: {} }`, and `serverInfo.name === 'second-brain-mcp'`.
- `tools/list` returns all 19 tools with valid JSON schemas.
- `tools/call` for `create_pages_bulk` invokes the injected `createPagesBulk` service and wraps the result in `{ content: [{ type: 'text', text: JSON.stringify(...) }] }`.
- `tools/call` for `create_or_upload_file` supports both `text_content` and `base64_content`.
- **(Review Focus #5)** Invalid JSON-RPC payload returns error code `-32600`; unknown tool returns `-32601`; missing required argument returns `-32602` (never throws unhandled exception).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mcp.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/lib/mcp.ts` and `src/app/api/mcp/route.ts`**

Keep `handleMcpRequest` pure and dependency-injectable (`services` defaults to `workspace.ts` + `files.ts`). Map `HttpError(400)` thrown by services to JSON-RPC `-32602` and return tool errors cleanly with `isError: true` when appropriate.

- [ ] **Step 4: Run tests and verify build**

Run: `node --test tests/mcp.test.ts` and `npm run build`
Expected: PASS and build exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcp.ts src/app/api/mcp/route.ts tests/mcp.test.ts
git commit -m "feat: add stateless Streamable HTTP MCP server endpoint"
```

---

### Task 7: Notion-Style Frontend UI, `/` Slash Commands, Realtime Sync & Deploy README

**Files:**
- Create: `src/app/login/page.tsx`
- Modify: `src/app/page.tsx`
- Create: `src/components/WorkspaceShell.tsx`
- Create: `src/components/PageEditor.tsx`
- Create: `src/components/SlashMenu.tsx`
- Create: `src/components/KanbanBlock.tsx`
- Create: `src/components/FileBlock.tsx`
- Create: `README.md`

**Interfaces:**
- Consumes: `/api/v1/*` routes and `getBrowserClient()` from `src/lib/supabase.ts` (for Supabase Auth login/logout and Realtime `postgres_changes` on `pages`, `blocks`, `files`).
- Produces: Complete Notion-like interactive web workspace + deployment/setup guide in `README.md`.

- [ ] **Step 1: Build `/login` and authenticated `/` shell (`src/app/login/page.tsx`, `src/app/page.tsx`, `src/components/WorkspaceShell.tsx`)**

- `/login`: Clean minimal email + password sign-in form using `getBrowserClient().auth.signInWithPassword(...)` (no public signup link).
- `src/app/page.tsx`: Server component checking Supabase session; redirects to `/login` if unauthenticated, otherwise renders `<WorkspaceShell />`.
- `WorkspaceShell.tsx`:
  - Left sidebar (collapsible on mobile): Workspace title, instant search box (`/api/v1/search`), **Reminders** drawer toggle (badge with overdue/due count), **Templates** section, **Files** drawer toggle, nested **Pages** tree with `+ New Page` and `+ Sub-page` actions, **API Keys** settings modal (create/copy-once/revoke `sb_...` keys + ready-to-copy MCP/REST snippets), and Sign Out.
  - Live sync: Subscribes to Supabase Realtime `postgres_changes` on `pages`, `blocks`, and `files` to refresh the active page/tree when the friend or agent makes changes (debounced so local typing isn't clobbered).

- [ ] **Step 2: Build `SlashMenu.tsx`, `KanbanBlock.tsx`, `FileBlock.tsx`, and `PageEditor.tsx`**

- `SlashMenu.tsx`: Triggered when typing `/` in any text block; arrow-key + Enter + click selection; filters across all commands (`/page`, `/kanban`, `/reminder`, `/template`, `/file`, `/h1`, `/h2`, `/h3`, `/todo`, `/bullet`, `/numbered`, `/toggle`, `/quote`, `/callout`, `/code`, `/divider`). Selecting `/template` shows saved templates to insert; selecting `/file` opens native file picker.
- `KanbanBlock.tsx`: Inline board with add/rename/delete columns, add/edit/delete cards (title, note, due date), and left/right or select-column move controls. Autosaves JSON back to `PATCH /api/v1/blocks/[id]`.
- `FileBlock.tsx`: Displays filename, size, Download button (`/api/v1/files/[id]/download`), **Edit** button (for text-editable files — opens modal with native `<textarea>` and Save via `PATCH /api/v1/files/[id]`), Rename, Replace file (`<input type="file">`), and Delete.
- `PageEditor.tsx`: Editable page icon & title, "Template" toggle, "+ Sub-page" / Delete page actions, ordered block list with debounced autosave (400ms), Enter to insert next block, Backspace on empty block to delete, Up/Down reorder buttons, and page-level drag-and-drop file upload (using signed upload URL -> finalize -> insert `file` block).

- [ ] **Step 3: Write `README.md`**

Concise setup & deployment guide:
1. Supabase setup (run `supabase/schema.sql`, disable public signups in Auth settings, insert the 2 emails into `allowed_emails`, create the 2 user accounts).
2. Local dev (`.env.local`, `npm install`, `npm run dev`, `npm test`).
3. Deploying to Vercel or Netlify (exact env vars).
4. Connecting the friend's agent via REST (`/api/v1/openapi.json`) or MCP (`/api/mcp` with `Authorization: Bearer sb_...`).

- [ ] **Step 4: Run full test suite and production build**

Run: `npm test` and `npm run build`
Expected: All 5 test files pass (`0` failures) and `npm run build` exits `0`.

- [ ] **Step 5: Commit**

```bash
git add src/app src/components README.md
git commit -m "feat: add Notion-style editor UI, slash commands, Realtime sync, and setup docs"
```
