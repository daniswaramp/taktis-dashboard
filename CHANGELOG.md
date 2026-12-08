# Changelog

All notable changes to **Taktis Second Brain Workspace** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-08

### Added
- **Notion-style Workspace UI:** Hierarchical page tree sidebar, slash-command block editor (`/database`, `/todo`, `/kanban`, `/callout`, `/code`, `/file`, `/page`, etc.), command palette (`Cmd/Ctrl+K`), dark/light theme, templates, unified reminders, and automatic inline **Sub-pages** section in pages.
- **Typed Project Databases & Views:** Multi-property database schemas (status, select, date, number, checkbox, relation, text, URL), Table and Kanban Board views with `Fit to width` option, side-peek details, property editing, and `activity_log` tracking.
- **REST API v1 & OpenAPI 3.1:** Full REST endpoints under `/api/v1/*` with session and scoped `sb_` Bearer API key authentication (`/api/v1/openapi.json`).
- **MCP Server & OAuth 2.1:** Streamable HTTP MCP endpoint (`/api/mcp`, `/mcp`, `/api/mcp/gemini`) with OAuth 2.1 + PKCE + Dynamic Client Registration supporting Claude, Antigravity, and Gemini Web tool schemas.
- **Notion ZIP & CSV Importer + Import Archives:** Client and server Notion `.zip`/`.csv` import (`POST /api/v1/import/notion`), attachment hydration, folder/database hierarchy nesting, bullet sub-page parsing, and raw archive storage (`import_archives`).
- **File Storage & Previews:** Supabase Storage integration with signed URL uploads, inline text/markdown editing, and HTML/SVG/image previews.
- **GitHub Version Control:** Initial `v1.0.0` release baseline, `CHANGELOG.md`, and `.github/workflows/release.yml` for tagged & manual SemVer releases.
