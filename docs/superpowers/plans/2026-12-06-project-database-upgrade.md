# Project Database Upgrade & MCP OAuth Implementation Plan

**Goal:** Upgrade `taktis-dashboard` from a document/block workspace into a full Notion-style project database with typed properties, multi-view rendering (Table, Board, List), unified reminders, AI-agent auditability, and OAuth 2.1 authentication (`client_id` + `client_secret`, PKCE, and Dynamic Client Registration) for MCP clients alongside existing `sb_...` API keys.

**Architecture:** Keep Notion's unified `pages` model rather than splitting into separate `projects`/`tasks` tables. A database is a `Page` with `is_database = true` and a typed `database_schema` JSONB definition; every row or Kanban card is a child `Page` with `properties` JSONB, full block content, and attached files. All mutations flow through `src/lib/workspace.ts` so the UI, `/api/v1/*`, and `/api/mcp` share identical validation and activity logging. MCP authentication supports both existing `sb_...` Bearer API keys and OAuth 2.1 `sbo_...` Bearer tokens backed by Supabase tables.

**Constraints:**

* Minimal dependencies (native HTML5 drag-and-drop, `<input type="date">`, `<select>`, Node `node:crypto` for OAuth PKCE/hashing, Tailwind CSS v4).

* Backward-compatible with existing `kanban` and `reminder` blocks, as well as existing `sb_...` API keys.

* Enforce `public.is_allowed_user()` RLS on any new content tables (`database_views`, `activity_log`), and keep `oauth_clients`, `oauth_codes`, and `oauth_tokens` RLS-locked with zero client policies (service-role only, matching `api_keys`).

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

* \[ \] **Create MCP OAuth tables (service-role only, RLS enabled with zero client policies):**

  * `public.oauth_clients`: `id uuid primary key`, `client_id text unique not null`, `client_secret_hash text` (SHA-256, nullable for public PKCE clients), `name text not null`, `redirect_uris text[] not null default '{}'`, `grant_types text[] not null default '{authorization_code,refresh_token}'`, `scopes text[] not null default '{mcp}'`, `created_by text`, `created_at timestamptz default now()`

  * `public.oauth_codes`: `code_hash text primary key`, `client_id text not null references public.oauth_clients(client_id) on delete cascade`, `user_email text not null`, `redirect_uri text not null`, `code_challenge text`, `code_challenge_method text`, `scope text`, `expires_at timestamptz not null`, `used_at timestamptz`

  * `public.oauth_tokens`: `id uuid primary key`, `token_hash text unique not null`, `refresh_token_hash text unique`, `client_id text not null references public.oauth_clients(client_id) on delete cascade`, `user_email text`, `scope text`, `expires_at timestamptz not null`, `revoked_at timestamptz`, `last_used_at timestamptz`, `created_at timestamptz default now()`

## Phase 2: Types, Validation & Service Layer (`src/lib/`)

* \[ \] **`src/lib/types.ts`:**

  * Define `PropertyType`: `'status' | 'priority' | 'select' | 'multi_select' | 'date' | 'person' | 'relation' | 'url' | 'number' | 'checkbox'`

  * Define `PropertyDefinition`, `DatabaseSchema`, `DatabaseView`, `DatabaseFilter`, `DatabaseSort`, and `ActivityLogEntry`

  * Extend `AuthContext['kind']` to `'user' | 'api_key' | 'oauth'` (with optional `clientId`)

  * Implement `validateDatabaseSchema(schema)` and `validatePageProperties(schema, properties)` (reject unknown types, invalid dates, non-numeric numbers, malformed relation UUID arrays)

  * Add `'database_view'` to `BLOCK_TYPES` so databases can also be embedded inside other project pages.

* \[ \] **`src/lib/workspace.ts`:**

  * `queryDatabaseItems(databaseId, { filter, sort, groupBy, search })`

  * `updatePageProperties(pageId, patch, actor)` with partial merge + validation + `activity_log` insert

  * `createDatabaseView(...)`, `updateDatabaseView(...)`, `deleteDatabaseView(...)`

  * Update `listReminders()` to merge `reminder` blocks with `pages` that have `properties.due_date` (excluding completed statuses)

  * Helper `migrateKanbanBlockToDatabase(blockId, actor)` to convert an existing inline `kanban` block into a child database page with real item pages.

* \[ \] **`src/lib/oauth.ts` & `src/lib/auth.ts`:**

  * Implement `createOAuthClient`, `verifyClientCredentials`, `createAuthorizationCode`, `exchangeAuthorizationCode` (verifying `redirect_uri`, `client_secret` if confidential, and PKCE `S256` `code_verifier`), `exchangeClientCredentials`, `refreshOAuthToken` (with token rotation), and `revokeOAuthToken`

  * Extend `authenticateRequest()` in `src/lib/auth.ts` to accept both `sb_...` (`api_keys`) and `sbo_...` (`oauth_tokens`, verifying non-revoked and `expires_at > now()`) Bearer tokens, attributing `actor` for `activity_log`.

## Phase 3: REST API (`/api/v1/*`), MCP Server & OAuth 2.1 Endpoints

* \[ \] **New Database & Activity REST endpoints:**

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

* \[ \] **MCP OAuth 2.1 Discovery & Auth Routes:**

  * `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/api/mcp` (RFC 9728 metadata pointing to the authorization server)

  * `GET /.well-known/oauth-authorization-server` (RFC 8414 metadata advertising `authorization_code`, `client_credentials`, `refresh_token`, `S256` PKCE, and registration endpoint)

  * Update `401` responses in `src/app/api/mcp/route.ts` / `handleMcpHttpPost` to include `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`

  * `POST /api/oauth/register` — RFC 7591 Dynamic Client Registration for MCP clients

  * `GET /oauth/authorize` + `POST /api/oauth/authorize` — Consent UI gated by Supabase session + `allowed_emails` (redirects unauthenticated users to `/login?next=...`)

  * `POST /api/oauth/token` — Supports `authorization_code` (with PKCE / secret), `client_credentials` (`client_id` + `client_secret` for headless agents), and `refresh_token`

  * `GET / POST /api/v1/oauth/clients` & `DELETE /api/v1/oauth/clients/[id]` — Session-authenticated management of OAuth `client_id` / `client_secret` pairs.

## Phase 4: Multi-View UI, OAuth Management & Editor Ergonomics (`src/components/`)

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

  * Subscribe to `database_views` in Realtime alongside `pages`, `blocks`, and `files`

  * Extend the **API Keys** sidebar modal (or add an **OAuth Clients** tab) so users can generate `client_id` + `client_secret` credentials, configure redirect URIs, and revoke active OAuth clients.

* \[ \] **`src/components/KanbanBlock.tsx`:**

  * Add inline tag editor input in the card edit form (tags are already validated/rendered) and native drag-and-drop between columns for legacy inline boards.

## Phase 5: Verification & Tests (`tests/`)

* \[ \] `tests/database-properties.test.ts` — schema validation, property coercion/rejection, partial property merge

* \[ \] `tests/database-query.test.ts` — filter/sort/group-by logic and unified reminders query

* \[ \] `tests/mcp-database.test.ts` — `query_database`, `create_database_item`, `update_item_properties`, and `activity_log` attribution

* \[ \] `tests/oauth.test.ts` — PKCE `S256` verification, `client_credentials` grant, `authorization_code` single-use enforcement, `refresh_token` rotation, expired/revoked `sbo_...` rejection, and `WWW-Authenticate` discovery header on `/api/mcp`

* \[ \] Run full verification before merging PR:

  ```bash
  npx tsc --noEmit
  npm test
  npm run build
  ```
