# Second Brain Workspace

A private, collaborative Notion-style workspace for two users and their AI agents, built with Next.js App Router, Tailwind CSS v4, Supabase (Postgres + Auth + Storage + Realtime), REST API (`/api/v1/*`), and a stateless Streamable HTTP MCP server (`/api/mcp`).

## Features

- **Nested pages & `/` slash commands:** `/page`, `/kanban`, `/reminder`, `/template`, `/file`, `/h1`, `/h2`, `/h3`, `/text`, `/todo`, `/bullet`, `/numbered`, `/toggle`, `/quote`, `/callout`, `/code`, `/divider`.
- **Inline Kanban boards, dated reminders & templates:** Manage columns/cards inline, track overdue reminders in the sidebar drawer, and save/apply reusable page templates.
- **Database-linked file storage:** Upload files via signed URLs (supports files > 4.5 MB on serverless hosts), download, rename, replace, delete, and edit UTF-8 text/code files inline.
- **Live Realtime sync:** Collaborators and AI agent edits sync automatically across open sessions.
- **Dual auth:** Human sign-in via Supabase cookie sessions + `allowed_emails` allowlist; AI agent access via scoped Bearer API keys (`sb_...`).

---

## 1. Supabase Setup

1. Create a new Supabase project.
2. Open **SQL Editor** and run [`supabase/schema.sql`](./supabase/schema.sql). This idempotently creates:
   - Tables: `pages`, `blocks`, `files`, `api_keys`, `allowed_emails`
   - RLS policies & Realtime publication (`supabase_realtime`) for `pages`, `blocks`, `files`
   - Private Storage bucket: `workspace-files`
3. Disable public signups:
   - Go to **Authentication -> Providers -> Email** (or **Authentication -> Sign In / Providers**) and disable **Allow new users to sign up** / **Enable signups**.
4. Insert the 2 allowed emails (lowercase) into `public.allowed_emails`:
   ```sql
   insert into public.allowed_emails (email) values
     ('you@example.com'),
     ('friend@example.com');
   ```
5. Create the 2 user accounts manually in **Authentication -> Users -> Add user** using those exact email addresses.

---

## 2. Local Development

1. Copy `.env.example` to `.env.local` and fill in your Supabase credentials:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   ALLOWED_EMAILS=you@example.com,friend@example.com
   ```
2. Install dependencies and start the dev server:
   ```bash
   npm install
   npm run dev
   ```
3. Run the typecheck and test suite:
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   ```

---

## 3. Deploying to Vercel or Netlify

Deploy the repository to Vercel or Netlify and configure these environment variables in your project settings:

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase public anon key (used by browser Auth & Realtime) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (server-only; never expose to the client) |
| `ALLOWED_EMAILS` | Optional | Comma-separated lowercase allowlist enforced alongside `public.allowed_emails` |

> Browser file uploads request a signed URL from `POST /api/v1/files/upload-url` and upload bytes directly to Supabase Storage (`PUT`), avoiding the 4.5 MB serverless request body limit on Vercel and Netlify.

---

## 4. Connecting Your Friend's AI Agent

1. Sign in to the web app at `/login`.
2. Click **API Keys** in the left sidebar and create a named key. Copy the generated `sb_...` token immediately (it is only shown once).

### Option A: Streamable HTTP MCP (`/api/mcp`)

Configure your MCP client with:

```json
{
  "mcpServers": {
    "second-brain": {
      "type": "http",
      "url": "https://your-workspace-domain.com/api/mcp",
      "headers": {
        "Authorization": "Bearer sb_YOUR_API_KEY"
      }
    }
  }
}
```

The MCP endpoint accepts JSON-RPC 2.0 `POST` requests (`initialize`, `tools/list`, `tools/call`) with `Authorization: Bearer sb_...` and exposes tools for pages, `create_pages_bulk`, blocks, reordering, search, reminders, templates, and file upload/read/edit/delete.

### Option B: REST API v1 (`/api/v1/*`)

Fetch the OpenAPI 3.1 schema at `/api/v1/openapi.json`:

```bash
curl -H "Authorization: Bearer sb_YOUR_API_KEY" \
  https://your-workspace-domain.com/api/v1/openapi.json
```

Example: list pages or create a nested tree in one call:

```bash
curl -X POST https://your-workspace-domain.com/api/v1/pages/bulk \
  -H "Authorization: Bearer sb_YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "pages": [
      {
        "title": "Project Plan",
        "blocks": [{ "type": "heading_1", "content": { "text": "Goals" } }],
        "children": [{ "title": "Research Notes" }]
      }
    ]
  }'
```
