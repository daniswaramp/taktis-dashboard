# Changelog

All notable changes to **Taktis Second Brain Workspace** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Semantic design tokens:** `src/app/globals.css` now defines a single token set (`--bg`, `--bg-sidebar`, `--surface`, `--text`, `--text-secondary`, `--text-tertiary`, `--border`, `--hover`, `--accent`, `--selection`, `--danger`, `--brand`, plus success/warning/code tokens) with light values on `:root` and dark overrides on `html.dark` (`body.dark` still works).
- **Annotation color palette:** 10 named colors (default, gray, brown, orange, yellow, green, blue, purple, pink, red), each with a text and background variable for light and dark (`--color-text-red`, `--color-bg-red`, ...), exposed as Tailwind utilities (`text-ann-red`, `bg-ann-red-bg`). All text/background pairs meet 4.5:1 contrast.
- **Tailwind utilities for tokens:** `bg-bg`, `bg-sidebar`, `bg-surface`, `text-fg`, `text-fg-secondary`, `text-fg-tertiary`, `border-line`, `bg-hover`, `bg-accent`, `text-danger-fg`, `bg-danger-subtle`, `bg-code`, and more, via `@theme inline`. Default font stacks for sans, serif and mono.
- **Design token enforcement test:** `tests/design-tokens.test.ts` fails on raw Tailwind palette classes (`text-neutral-500`, `bg-red-50`, ...) and arbitrary hex colors (`bg-[#2383E2]`) in `src/components` and `src/app`.
- **Workspace switcher:** the sidebar header is now the Taktis mark, the workspace name and a chevron (`src/components/WorkspaceSwitcher.tsx`). It opens a keyboard-accessible menu (`role="menu"`, arrow keys, Home/End, Esc returns focus, click outside closes) with the signed-in email, Settings, a Light / Dark / System theme choice, Import from Notion and Log out. The duplicated email and sign-out row at the bottom of the sidebar was removed.
- **Flash-free theme on every page:** `light`, `dark` or `system` (default), stored in `localStorage` key `taktis-theme` (old `light`/`dark` values still work). An inline script in the root layout `<head>` sets `html.dark` before first paint and follows OS changes while on `system`. `/login` and `/oauth/authorize` now respect the theme. Shared helpers live in `src/lib/theme.ts`.
- **Logo assets:** `public/taktis-logo-dark.svg` (same artwork, navy recolored to near-white, teal lightened), plus a symbol-only `taktis-mark.svg` and `taktis-mark-dark.svg`. New `TaktisLogo` component (`src/components/ui/TaktisLogo.tsx`) shows the right variant per theme with CSS only.
- Tests for the theme resolver, the boot script and the logo assets (`tests/theme.test.ts`, `tests/logo-assets.test.ts`).
- **Trash with restore and Undo:** deleting a page now moves it and its sub-pages to Trash instead of deleting it. A "Moved to Trash" toast (or "N pages moved to Trash") offers Undo, and there is no confirm dialog. Trash lives in the sidebar's lower section: a 414px panel with search, per-row Restore and Delete forever (with a confirmation dialog), an empty state, and Esc / arrow-key support. Opening a trashed page shows it read-only under a full-width "This page is in Trash." banner with Restore page and Delete from Trash. If the other user trashes the page you have open, it switches to that banner state live. Pages in Trash for over 30 days are deleted automatically (checked whenever Trash is listed).
- **Trash data model:** `pages.deleted_at` and `pages.deleted_by` (plus an index on `(archived, deleted_at)`); `archived = true` is the in-Trash flag. Every page trashed in one action shares one `deleted_at`, so restore brings back exactly that set. Restoring a page whose parent is still in Trash puts it at the top level. **Re-run `supabase/schema.sql` in the Supabase SQL editor** (idempotent) before using this version.
- **REST:** `GET /api/v1/trash?query=`, `POST /api/v1/trash/{id}/restore`, `DELETE /api/v1/trash/{id}` (permanent, only for pages in Trash). `GET /api/v1/pages/{id}?include_trashed=true` opens a trashed page (the web app uses it). OpenAPI updated.
- **MCP:** new tools `list_trash`, `restore_page`, `delete_page_permanently`. Existing tools keep their names and input schemas.
- **Toasts:** reusable `ToastProvider` / `useToast()` (`src/components/ui/Toast.tsx`): bottom-left, max 3, 5 second auto-dismiss that pauses on hover or focus, optional action button, `role="status"` live region, no animation under `prefers-reduced-motion`.
- Tests for soft delete, restore, purge, expiry, trashed-page read/write guards, the REST and MCP contracts, and an MCP backwards-compatibility check of every pre-existing tool across the `/api/mcp`, `/mcp` and `/api/mcp/gemini` tool lists (`tests/trash.test.ts`).

### Changed
- **Taktis navy accent:** the interactive accent is now Taktis navy instead of blue. Light: `--accent #0c2c49`, `--accent-hover #16406a`, `--on-accent #ffffff`. Dark: `--accent #8db3dc` (navy-light, so it stays visible on `#191919`), `--accent-hover #a5c4e5`, `--on-accent #0c2c49`. Selection color follows. Accent text is 14.3:1 (light) and 8.1:1 (dark) on the page background; filled buttons with `text-on-accent` are 14.3:1 and 6.5:1.
- `AGENTS.md` (auto-generated by `next dev`) is now git-ignored.
- The tab icon is now the Taktis mark (light and dark variants by OS color scheme) instead of the wide wordmark.
- `--text-secondary` in light mode is now `#706f6b` (was `#787774`) so secondary text reaches 5.03:1 on white and 4.69:1 on the sidebar background.
- Theme state is no longer toggled on `<body>`; `html.dark` is the single source of truth and the `body.dark` selectors were removed from `globals.css`.
- Replaced hardcoded palette classes and hex literals across the workspace shell, page editor, kanban block, database views, file block, import modal, icon picker, markdown renderer, and the login, OAuth and error screens with token utilities. No layout or behavior changes.
- Database select/status option badges now use the annotation palette; legacy option colors (`neutral`, `amber`, `emerald`, `rose`) are aliased to gray, yellow, green and red.
- Legacy `--n-*` variables and `.n-*` helper classes are now aliases of the new tokens.
- `::selection` uses `--selection`; default border color follows `--border` instead of `currentColor`.
- `DELETE /api/v1/pages/{id}` and the MCP `delete_page` tool now soft-delete (move to Trash) and keep their response shapes. `PATCH` / `update_page` with `archived: true` does the same, and `archived: false` restores.
- Trashed pages are hidden from page lists, search, reminders, templates, database items, activity and file lists. Reading one by id is a 404 (`PAGE_IN_TRASH`); writing to one (edit, add blocks, create under it, move into it) is a 409 (`PAGE_IN_TRASH`).
- The bulk "Delete selected" action in the sidebar is now "Move to Trash (N)" with Undo instead of a confirm step, and the page's Delete button no longer asks for confirmation.

### Fixed
- **Dark mode:** added `@custom-variant dark (&:where(.dark, .dark *))` so Tailwind's `dark:` variant follows the `dark` class on `<html>` instead of the OS `prefers-color-scheme`. The page editor, kanban block, modals and forms previously rendered light colors on a dark page.
- The Taktis logo stays legible in dark mode (now via dedicated dark artwork instead of a CSS `invert` filter).
- The workspace no longer flashes light before switching to dark on load.

## [1.1.0] - 2026-12-08

### Added
- **Markdown Loading & Rendering:** Added shared `src/lib/markdown.tsx` renderer, inline/paste Markdown support in `PageEditor`, inline `.md` / `.csv` / `.txt` previews in `FileBlock`, and one-click `Insert into page` for uploaded `.md` files.
- **Hold-and-Drag Side Panel Resizing:** Added draggable resize handles (`cursor-col-resize`, persisted in `localStorage`) to the left sidebar, right drawer, and database side-peek panel.
- **Full-Canvas Drag-and-Drop File Upload:** Capture-phase drag-and-drop across the entire page canvas (including margins and over text blocks) plus explicit `Upload / Drop files` action.
- **Fit to Width Everywhere:** Added `Fit width` toggle directly in `DatabaseView` toolbar synced with page-level `Fit to width` for fixed proportional tables and responsive boards.
- **Page & Sub-page Favicon Picker:** Added `PageIconPicker` with preset emojis, custom emoji, and website domain/URL favicon resolution across page headers, sub-pages, sidebar, databases, and browser tab favicon.
- **All 10 Database Views:** Expanded `database_views` schema & UI to support `kanban`, `table`, `board`, `gallery`, `list`, `chart`, `dashboard`, `timeline`, `feed`, and `calendar` views.
- **Flat Page Hierarchy Guard:** Flattened legacy multi-layer workspace pages (`depth <= 1`) and enforced max 1 sub-page layer (`page -> sub-page`) in workspace service, UI, and Notion ZIP importer.

## [1.0.0] - 2026-12-08

### Added
- **Notion-style Workspace UI:** Hierarchical page tree sidebar, slash-command block editor (`/database`, `/todo`, `/kanban`, `/callout`, `/code`, `/file`, `/page`, etc.), command palette (`Cmd/Ctrl+K`), dark/light theme, templates, unified reminders, and automatic inline **Sub-pages** section in pages.
- **Typed Project Databases & Views:** Multi-property database schemas (status, select, date, number, checkbox, relation, text, URL), Table and Kanban Board views with `Fit to width` option, side-peek details, property editing, and `activity_log` tracking.
- **REST API v1 & OpenAPI 3.1:** Full REST endpoints under `/api/v1/*` with session and scoped `sb_` Bearer API key authentication (`/api/v1/openapi.json`).
- **MCP Server & OAuth 2.1:** Streamable HTTP MCP endpoint (`/api/mcp`, `/mcp`, `/api/mcp/gemini`) with OAuth 2.1 + PKCE + Dynamic Client Registration supporting Claude, Antigravity, and Gemini Web tool schemas.
- **Notion ZIP & CSV Importer + Import Archives:** Client and server Notion `.zip`/`.csv` import (`POST /api/v1/import/notion`), attachment hydration, folder/database hierarchy nesting, bullet sub-page parsing, and raw archive storage (`import_archives`).
- **File Storage & Previews:** Supabase Storage integration with signed URL uploads, inline text/markdown editing, and HTML/SVG/image previews.
- **GitHub Version Control:** Initial `v1.0.0` release baseline, `CHANGELOG.md`, and `.github/workflows/release.yml` for tagged & manual SemVer releases.
