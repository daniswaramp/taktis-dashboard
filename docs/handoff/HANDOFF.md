# Taktis Workspace: Notion-parity handoff

This is the state as of 2026-12-12, on branch `claude/amazing-allen-6cpn6e`. Read this file top to bottom before you touch code.

## 0. Goal and owner decisions

The goal is to make Taktis Workspace about 95–97% similar to Notion in features, look and utility. Keep the Taktis logo, polish the UX, and preserve and extend the owner's MCP connections.

The full PRD is a Claude Doc titled "PRD: Taktis Workspace — Paritas Notion (UI, Fitur & UX)", in Indonesian: https://claude.ai/artifact/KHTPPnLCnGRoUdMzu1Syco. This file has everything an agent needs, so the PRD is optional.

Owner decisions (final):

| Topic | Decision |
|---|---|
| UI language | **English**, like Notion. Sample content may be Indonesian. |
| Logo | Keep the Taktis SVG logo top-left in the sidebar (`src/components/ui/TaktisLogo.tsx`, `public/taktis-*.svg`). |
| Accent color | **Taktis navy**. Light `#0c2c49`, dark `#8db3dc`. Already in tokens. |
| Editor | **TipTap v3** (ProseMirror). The spike is done and was GO (see §3). |
| Drag handle | Write our own (about 150 lines). Do not use `@tiptap/extension-drag-handle`, which bundles Yjs (+44 KB gzip). |
| Block nesting | Flat blocks for now. Real nested toggles and lists come later via `blocks.parent_id`. |
| Reminders / Files / Updates | Merged. Inbox holds updates and reminders, and Files live under Search. Nothing may be lost. |
| Realtime | Supabase **free tier**. Presence and Inbox only. No live co-editing. |
| Reference designs | The 3 approved mockups in `docs/handoff/mockups/`. The owner said: **"I want this to be as mockup."** |
| Comparison | There is no Notion account to compare against. Use standard Notion templates and behaviour as the reference. |

## 1. Stack, commands and rules

- Stack: Next.js 16 App Router, React 19, Tailwind CSS v4, TypeScript, Supabase (Postgres, Auth, Storage, Realtime). Deployed on Vercel, region `sin1`. Node 22.
- **Read `AGENTS.md`.** This Next.js version has breaking changes, so check `node_modules/next/dist/docs/` before writing Next code.
- Install: `npm ci`
- Verify. All three must pass before every commit:

```bash
npx tsc --noEmit
```

```bash
npm test
```

```bash
NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy SUPABASE_SERVICE_ROLE_KEY=dummy NEXT_TELEMETRY_DISABLED=1 npm run build
```

- Tests run under node:test via `tsx --test tests/*.test.ts`. The current count is **189 passing**.
- **Design tokens only.** `tests/design-tokens.test.ts` fails on raw Tailwind palette classes (`bg-gray-100`, `text-blue-600`, …) or hex literals in `src/components` and `src/app`. Use these instead:
  - Surfaces and text: `bg-bg`, `bg-sidebar`, `bg-surface`, `text-fg`, `text-fg-secondary`, `text-fg-tertiary`
  - Lines and states: `border-line`, `bg-hover`, `bg-active`
  - Accent: `bg-accent`, `bg-accent-hover`, `text-on-accent`
  - Status and code: danger/success/warning tokens, `bg-code`
  - Annotation colors: `text-ann-<c>`, `bg-ann-<c>-bg`
  - Overlays: `bg-paper`, `bg-scrim`
  - Tokens are defined in `src/app/globals.css`.
- Dark mode uses the `dark` class on `<html>`. The localStorage key is `taktis-theme` (`light` | `dark` | `system`). See `src/lib/theme.ts`. Every screen must look right in both themes.
- There are no real Supabase credentials in dev. For visual checks, build a **dev-only harness route** that renders real components with mock data. It must 404 in production via `if (process.env.NODE_ENV === 'production') notFound();`. Examples: `src/app/dev/shell/`, `src/app/dev/editor-spike/`. Then screenshot it with Playwright.
- Never put a real user email in code, mockups or tests. Use `pemilik@taktis.id`-style placeholders.
- Commit only on `claude/amazing-allen-6cpn6e` unless the owner says otherwise. Use small, logical commits.

## 2. MCP and API compatibility (critical)

The owner has live MCP connections, so these must keep working:

- **Endpoints:** `/api/mcp`, `/mcp`, `/api/mcp/gemini`.
- **Auth:** OAuth 2.1 + PKCE + DCR (`/api/oauth/*`, `/.well-known/*`) and `sb_…` API keys.
- **REST:** `/api/v1/*`, with OpenAPI at `/api/v1/openapi.json`.

Rules:

1. **Never rename or remove an MCP tool, argument or output field.** Only add.
2. `tests/mcp.test.ts`, `tests/trash.test.ts` and `tests/nesting-favorites.test.ts` lock the tool list on all three routes. They currently cover **29 tools**:
   - The original 23: add_blocks, apply_template, create_database_item, create_or_upload_file, create_page, create_pages_bulk, delete_block, delete_file, delete_page, edit_file, get_page, list_activity, list_files, list_pages, list_reminders, list_templates, query_database, read_file, reorder_blocks, search_workspace, update_block, update_item_properties, update_page.
   - Trash: list_trash, restore_page, delete_page_permanently.
   - Shell: move_page, set_favorite, list_favorites.
3. Agents read and write block text through `content.text` (`content.title` for toggles). This must stay authoritative (see §3 for `rich_text`).
4. Every new feature should get matching MCP tools and REST routes, documented in OpenAPI and covered by a test.
5. Later MCP work from the PRD:
   - **M4:** markdown read/write tools (`get_page_markdown`, `append_markdown`).
   - **M5:** agent attribution in activity and read-only API keys.
   - **M6:** a "Test connection" button in Settings → Connections / MCP.

## 3. Done so far (all on the branch)

| Commit | What |
|---|---|
| `3b6d915` | **Design tokens and dark mode.** Semantic CSS vars, `@custom-variant dark`, about 420 palette classes and 67 hex literals replaced, and the design-tokens test. |
| `2de8a1e` | **Shell foundation.** Taktis logo, workspace switcher (Settings / Theme / Import from Notion / Log out), flash-free Light/Dark/System theme with a boot script, and favicons. |
| `30171cb` | **Accent.** Navy interactive accent. |
| `b08d38e` | **Trash.** Soft delete (`archived` + `deleted_at` + `deleted_by`), plus restore, permanent purge, 30-day auto-purge and an Undo toast. Adds `TrashPanel`, `TrashBanner`, and REST `/api/v1/trash*`. |
| `3538d68`, `d8ace29` | **TipTap spike.** `src/lib/editor/blockDoc.ts` (blocks ↔ doc mapping, minimal save-op diff), `src/lib/editor/extensions.ts`, and the dev route `/dev/editor-spike`. 33 tests. Every BlockType round-trips, and 1,000-block operations take about 2 ms. |
| `1fc10f4` | **Shell, WIP (interrupted).** See §4.1. |

### TipTap spike notes, for Task 5

- **Packages:** `@tiptap/*` 3.35.2 is installed.
- **Mapping:** one top-level node per DB block row, and each node carries a `blockId` attr. The non-text types (kanban, reminder, file, child_page, database_view, unknown) become an `atomBlock` that keeps its content untouched.
- **Save ops:** `diffDocument(prevBlocks, doc)` returns `{create, update, delete, reorder}`. Reorders are minimal (computed with LIS).
- **`rich_text`:** a new column, `blocks.rich_text jsonb`, already in schema.sql. Spans look like `{text, annotations:{bold,italic,underline,strikethrough,code,color}, href?}`. Text stays authoritative:
  - `rich_text` is honoured only if its concatenated text equals `content.text`.
  - When `content` is updated without `rich_text`, reset `rich_text` to null.
  - Output `rich_text` only when it is non-null.
- **React gotchas** (all already solved in `src/components/editor-spike/SpikeEditor.tsx`):
  - Keep `useEditor` options and extension configs referentially stable.
  - Never position the slash menu in a layout effect keyed on `clientRect()`.
  - Use id-preserving input rules and the `convertBlockAt` helper, because TipTap's `setNode` drops attrs.
- **IME:** skip or defer saves while `view.composing`.
- **Lazy load:** load the editor with `next/dynamic`.
- **Helper scripts:** the spike's Playwright scripts (e2e, latency, paste, IME) were in an ephemeral scratchpad and are gone. Rewrite them as needed.

## 4. Remaining work, in order

Work one task at a time. Verify (§1), screenshot the result against the mockup, then commit.

### 4.1 Finish the shell (mockup 1), WIP in `1fc10f4`

Reference: `docs/handoff/mockups/mockup-1-shell.png`. Exact spacing and sizes are in `mockup-1-shell.html`. Ignore the dark caption bar at the bottom of the mockups, which is an annotation.

Already implemented. It compiles, 189 tests pass and the build passes, but **it has not been visually checked**:

- **Components:** `src/components/shell/` holds Sidebar, PageTree, TopBar, SearchDialog, InboxPanel, HomeView, PageActivityPanel, SettingsModal, FilesManager, TemplatesPanel and hooks, plus `src/components/ui/FloatingMenu.tsx`.
- **Libraries:** `src/lib/page-tree.ts` and `src/lib/activity.ts`.
- **Nesting:** unlimited page nesting (the `MAX_DEPTH_EXCEEDED` throw was removed), with cycle prevention.
- **Favorites:**
  - Columns `pages.favorited_at` and `favorited_by`.
  - REST `/api/v1/favorites`; the page PATCH route was touched.
  - MCP `set_favorite`, `list_favorites` and `move_page`.
  - A trigger keeps "Edited Xm ago" unchanged when a page is starred.
- **Harness:** the dev route `src/app/dev/shell/` (Harness.tsx).

To do:

1. **Run the harness and fix it.** Run `npm run dev`, open `/dev/shell`, and screenshot at 1440×900 in light and dark. Capture: the default view, the workspace menu with the Theme submenu, the search dialog (Cmd/Ctrl+K), a page row on hover (`···` and `+`), and the collapsed sidebar. Compare each against mockup 1 and fix the differences.
2. **Check every item against the spec:**
   - **Sidebar:**
     - Default width about 240px, resizable from 200 to 480px with the width persisted, and collapsible with `«|` and Cmd/Ctrl+\.
     - Header: logo, "Taktis", chevrons. The collapse and `+` buttons appear on hover.
     - Top items: Search, Home, Inbox, Settings.
     - Favorites section, shown only when it has items.
     - Private tree with chevrons. Expanded state is persisted. Indent is 12–14px per level. The active row uses `bg-active`.
     - Hover menu on rows: Add to favorites, Rename, Duplicate (if supported), Move to Trash, and `+` for a sub-page.
     - Bottom: Templates, Trash.
   - **Top bar:**
     - Height about 44px.
     - Breadcrumbs with icons, clickable, truncated with "…".
     - Right side: "Edited Xm ago", Share (the existing share/MCP modal), the clock (page activity), a star (favorite) and `···` (page menu).
     - **No comments icon** until comments exist.
   - **Settings** must have a clearly labelled **Connections / MCP** section. The owner's MCP setup must stay one click away.
   - **Accessibility:** Tab and Enter work through the tree, `aria-expanded` and `aria-current` are set, focus rings are visible, and icon buttons have labels.
3. **Check the real app for regressions.** The diff removed about 2,000 lines from `WorkspaceShell.tsx` and touched `PageEditor.tsx`. Make sure the old Reminders, Files and Updates features are all reachable from Inbox or Search, and that Import from Notion still works.
4. **Squash or follow up.** Squash or amend the WIP commit message, or add a follow-up commit, so the history doesn't say "WIP".

### 4.2 Apply the Supabase migration (owner's live DB)

Live features fail until these run. Trash/delete, rich_text and favorites all need new columns.

`supabase/schema.sql` is idempotent: every statement uses `if not exists`, `drop … if exists` or `create or replace`. The simplest path is to paste the **whole file** into the Supabase SQL Editor and run it.

- **Option A:** the owner runs it in the SQL Editor.
- **Option B:** an agent with a Supabase **personal access token** (it starts with `sbp_`; create one at supabase.com/dashboard/account/tokens) calls `POST https://api.supabase.com/v1/projects/{ref}/database/query` with body `{"query": "<sql>"}`. Find `{ref}` with `GET /v1/projects`.
  - The last attempt failed with `401 JWT could not be decoded`. The saved credential was probably not an `sbp_` token, for example the project's anon or service_role key instead.
  - Remind the owner to revoke the token afterwards.

After the migration, check that these columns exist:
- `pages.deleted_at`
- `pages.deleted_by`
- `pages.favorited_at`
- `pages.favorited_by`
- `blocks.rich_text`

Also confirm the trigger `set_pages_updated_at` calls `public.set_pages_updated_at()`.

### 4.3 Task 5: replace the editor with TipTap (mockup 3)

Reference: `docs/handoff/mockups/mockup-3-editor.png` and `.html`. Spike screenshots are in `docs/handoff/mockups/task4-*.png`.

1. **`rich_text` in the service and API.**
   - `src/lib/workspace.ts`: `addBlocks` and `updateBlock`, using the reset rule, validation and a null-dropping serializer.
   - Also update `src/lib/types.ts` and the OpenAPI route.
   - Test it in `tests/workspace-service.test.ts`.
   - MCP tests must stay unchanged, apart from optionally adding `rich_text`.
2. **Batch save endpoint.** Add `POST /api/v1/pages/[id]/blocks/batch`. It applies the `SaveOps` shape transactionally: delete, then create (with client UUIDs), then update, then reorder (fractional positions are allowed).
3. **`src/components/editor/PageBlockEditor.tsx`.** Build it from `SpikeEditor` without the debug panel.
   - Autosave with about a 600 ms debounce, skipped while composing.
   - Flush on blur and unload.
   - Merge realtime agent edits only for changed blocks, and never into the block the user is typing in.
4. **Move the spike parts into `src/components/editor/`.** That covers BubbleToolbar, SlashMenu, slashExtension, AtomView and editor.css.
   - Replace AtomView with real embeds as React node views: KanbanBlock, DatabaseView, FileBlock, reminders and child-page links.
   - Add slash items for Table/Database, Kanban and File, using the existing upload flow.
5. **Custom drag handle.** Write the ⋮⋮ and `+` gutter (about 150 lines), and remove `@tiptap/extension-drag-handle` and `-react` from package.json.
6. **Port the rest of PageEditor.** Paste of Notion markdown (`parseNotionMarkdownToBlocks`), page title and icon, and the Trash/Undo toast.
7. **Swap it in behind a flag.** Keep `PageEditor.tsx` behind a feature flag for one release, then delete it along with `SlashMenu.tsx` and the dead parts of `lib/markdown.tsx`.
8. **Clean up.** Lazy-load with `next/dynamic`. Delete or keep the dev-only `src/app/dev/editor-spike`.
9. **Test in the browser with Playwright.** Cover: split/merge keeping ids, markdown rules, bubble toolbar, slash menu, undo/redo, drag reorder, paste from Google Docs/Notion, and 1,000 blocks.

### 4.4 Page header and cover (mockup 2)

Reference: `docs/handoff/mockups/mockup-2-header.png` and `.html`.

- Hover row above the title: "Add icon", "Add cover", "Add comment" (hide the last until comments exist).
- Emoji picker.
- Cover: gallery, upload or link. Supports "Change cover" and reposition.
- Large title.
- Page options: full width, small text, font (Default / Serif / Mono).
- Needs columns such as `pages.cover_url`, `cover_position` and `page settings jsonb` as idempotent migrations, plus MCP/REST fields. Add these, never rename.

### 4.5 Phase 2: core parity, target ≥85%

- Kanban → database migration. `migrateKanbanBlockToDatabase` already exists in workspace.ts; remove the duplicate JSON kanban block UX.
- Database views: table, board, list, gallery, calendar, timeline.
- Filters and sorts on any property, not just status. Property types and editing. Grouping.
- Cmd+K search improvements: full-text search, filters, and recents.
- Blocks: image, table, columns, toggle headings, embeds, rich paste.
- Settings polish: Account, Appearance, Connections/MCP (M6 test connection), API keys, Import.
- Real nested blocks via `blocks.parent_id`, for toggles and nested lists.

### 4.6 Phase 3: polish and long tail, target ≥95%

- Mentions: @page, @person, and @date (which replaces reminders).
- Inbox notifications and the Home dashboard.
- Comments and discussions, backlinks, text and background colors everywhere.
- Formula and rollup properties, database templates.
- Mobile layout, onboarding, and export (Markdown/PDF).
- Presence via Supabase Realtime (free tier).
- Run the 204-item parity checklist side by side against Notion's standard templates.

## 5. Gate checklist for every task

- [ ] `npx tsc --noEmit` is clean.
- [ ] `npm test` passes with no failures, and the test count has gone up for new features.
- [ ] The production build succeeds with the dummy env.
- [ ] MCP: no tool, argument or output removed or renamed. New tools are tested on all 3 routes.
- [ ] Only design tokens are used. Light and dark screenshots have been compared with the mockup.
- [ ] Any schema change is idempotent, lives in `supabase/schema.sql`, and the owner is told to run it.
- [ ] No real emails or secrets are committed.
