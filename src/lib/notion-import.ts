import { strFromU8, unzipSync } from 'fflate';
import type { BlockType, DatabaseSchema, PropertyDefinition, PropertyOption } from './types';

const NOTION_ID_SUFFIX_RE = /\s+[0-9a-f]{32}$/i;
const NOTION_ALL_CSV_SUFFIX_RE = /(?:_all)?$/i;

export interface ParsedBlockInput {
  type: BlockType;
  content: Record<string, unknown>;
}

export interface ImportedDatabaseItem {
  title: string;
  properties: Record<string, unknown>;
  blocks: ParsedBlockInput[];
  attachmentPaths: string[];
}

export interface ImportedDatabase {
  id: string;
  title: string;
  parentPath: string | null;
  schema: DatabaseSchema;
  items: ImportedDatabaseItem[];
}

export interface ImportedPage {
  id: string;
  title: string;
  path: string;
  parentPath: string | null;
  blocks: ParsedBlockInput[];
  attachmentPaths: string[];
}

export interface ImportedAttachment {
  path: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface NotionImportPlan {
  databases: ImportedDatabase[];
  pages: ImportedPage[];
  attachments: Map<string, ImportedAttachment>;
}

export function stripNotionId(rawName: string): string {
  const withoutExt = rawName.replace(/\.(md|csv)$/i, '');
  const withoutAll = withoutExt.replace(NOTION_ALL_CSV_SUFFIX_RE, '');
  const cleaned = withoutAll.replace(NOTION_ID_SUFFIX_RE, '').trim();
  return cleaned || 'Untitled';
}

function guessMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    case 'pdf':
      return 'application/pdf';
    case 'csv':
      return 'text/csv';
    case 'json':
      return 'application/json';
    case 'txt':
      return 'text/plain';
    case 'md':
      return 'text/markdown';
    case 'html':
    case 'htm':
      return 'text/html';
    case 'xml':
      return 'application/xml';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'zip':
      return 'application/zip';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    default:
      return 'application/octet-stream';
  }
}

export function extractNotionZipEntries(zipBytes: Uint8Array, depth = 0): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const raw = unzipSync(zipBytes);

  for (const [rawPath, bytes] of Object.entries(raw)) {
    const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').normalize('NFC');
    if (!normalized || normalized.endsWith('/') || normalized.startsWith('__MACOSX/')) {
      continue;
    }
    if (normalized.toLowerCase().endsWith('.zip') && depth < 2) {
      const nested = extractNotionZipEntries(bytes, depth + 1);
      for (const [nPath, nBytes] of nested.entries()) {
        out.set(nPath, nBytes);
      }
      continue;
    }
    out.set(normalized, bytes);
  }

  return out;
}

export function parseCsv(csvText: string): Array<Record<string, string>> {
  const text = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmpty.length === 0) return [];

  const headers = nonEmpty[0].map((h) => h.trim());
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < nonEmpty.length; i++) {
    const row = nonEmpty[i];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (row[c] ?? '').trim();
    }
    records.push(obj);
  }

  return records;
}

const OPTION_COLORS = ['neutral', 'blue', 'amber', 'emerald', 'rose'];

function toPropId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function toOptionId(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'option';
}

export function inferDatabaseSchemaFromRows(rows: Array<Record<string, string>>): {
  titleColumn: string;
  schema: DatabaseSchema;
  mapRowProperties: (row: Record<string, string>) => Record<string, unknown>;
} {
  if (rows.length === 0) {
    return {
      titleColumn: 'Name',
      schema: { properties: [] },
      mapRowProperties: () => ({}),
    };
  }

  const columns = Object.keys(rows[0]);
  const titleColumn =
    columns.find((c) => /^(name|title|task|project)$/i.test(c)) ?? columns[0];

  const properties: PropertyDefinition[] = [];
  const mappers: Array<{ col: string; def: PropertyDefinition }> = [];

  for (const col of columns) {
    if (col === titleColumn) continue;
    const id = toPropId(col) || `prop_${properties.length}`;
    const values = rows.map((r) => (r[col] ?? '').trim()).filter(Boolean);
    const lowerCol = col.toLowerCase();

    let def: PropertyDefinition;
    if (
      values.length > 0 &&
      values.every((v) => /^(yes|no|true|false|checked|unchecked)$/i.test(v))
    ) {
      def = { id, name: col, type: 'checkbox' };
    } else if (
      /date|due|deadline/i.test(lowerCol) ||
      (values.length > 0 && values.every((v) => !Number.isNaN(Date.parse(v)) && !/^\d+$/.test(v)))
    ) {
      def = { id: /due/i.test(lowerCol) ? 'due_date' : id, name: col, type: 'date' };
    } else if (/url|link|website/i.test(lowerCol)) {
      def = { id, name: col, type: 'url' };
    } else if (
      values.length > 0 &&
      values.every((v) => !Number.isNaN(Number(v)) && v !== '')
    ) {
      def = { id, name: col, type: 'number' };
    } else if (/tag|label|multi/i.test(lowerCol) || values.some((v) => v.includes(','))) {
      const optSet = new Set<string>();
      for (const v of values) {
        for (const part of v.split(',')) {
          const t = part.trim();
          if (t) optSet.add(t);
        }
      }
      const options: PropertyOption[] = [...optSet].map((label, idx) => ({
        id: toOptionId(label),
        label,
        color: OPTION_COLORS[idx % OPTION_COLORS.length],
      }));
      def = { id, name: col, type: 'multi_select', options };
    } else if (/status|state|stage/i.test(lowerCol)) {
      const unique = [...new Set(values)];
      const options: PropertyOption[] = unique.map((label, idx) => ({
        id: toOptionId(label),
        label,
        color: OPTION_COLORS[idx % OPTION_COLORS.length],
      }));
      def = { id: 'status', name: col, type: 'status', options };
    } else if (/priority/i.test(lowerCol)) {
      const unique = [...new Set(values)];
      const options: PropertyOption[] = unique.map((label, idx) => ({
        id: toOptionId(label),
        label,
        color: OPTION_COLORS[idx % OPTION_COLORS.length],
      }));
      def = { id: 'priority', name: col, type: 'priority', options };
    } else if (/assignee|owner|person|user/i.test(lowerCol)) {
      def = { id, name: col, type: 'person' };
    } else {
      const unique = [...new Set(values)];
      if (unique.length > 0 && unique.length <= 12) {
        def = {
          id,
          name: col,
          type: 'select',
          options: unique.map((label, idx) => ({
            id: toOptionId(label),
            label,
            color: OPTION_COLORS[idx % OPTION_COLORS.length],
          })),
        };
      } else {
        def = { id, name: col, type: 'person' };
      }
    }

    properties.push(def);
    mappers.push({ col, def });
  }

  const mapRowProperties = (row: Record<string, string>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const { col, def } of mappers) {
      const rawVal = (row[col] ?? '').trim();
      if (!rawVal) continue;
      switch (def.type) {
        case 'checkbox':
          out[def.id] = /^(yes|true|checked)$/i.test(rawVal);
          break;
        case 'number': {
          const n = Number(rawVal);
          if (!Number.isNaN(n)) out[def.id] = n;
          break;
        }
        case 'date': {
          const parsed = Date.parse(rawVal);
          if (!Number.isNaN(parsed)) {
            out[def.id] = new Date(parsed).toISOString().slice(0, 10);
          }
          break;
        }
        case 'multi_select':
          out[def.id] = rawVal
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          break;
        case 'status':
        case 'priority':
        case 'select':
          out[def.id] = toOptionId(rawVal);
          break;
        case 'url':
          try {
            new URL(rawVal);
            out[def.id] = rawVal;
          } catch {
            // Skip invalid URLs in Notion CSV cells.
          }
          break;
        default:
          out[def.id] = rawVal;
      }
    }
    return out;
  };

  return { titleColumn, schema: { properties }, mapRowProperties };
}

function resolveRelativeZipPath(baseDir: string, href: string): string {
  const rawHref = href.trim().replace(/^<|>$/g, '').split('#')[0].split('?')[0];
  let decodedHref = rawHref;
  try {
    decodedHref = decodeURIComponent(rawHref);
  } catch {
    // Keep raw path when percent-encoding is malformed (e.g. literal "100%").
  }
  const cleanHref = decodedHref.replace(/\\/g, '/').normalize('NFC');
  const parts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of cleanHref.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

export function parseNotionMarkdownToBlocks(
  markdown: string,
  opts: { pageTitle?: string; baseDir?: string; knownAttachmentPaths?: Set<string> } = {}
): { blocks: ParsedBlockInput[]; attachmentPaths: string[] } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlockInput[] = [];
  const attachmentPaths: string[] = [];

  let i = 0;
  if (lines[0]?.startsWith('# ')) {
    const firstHeading = lines[0].slice(2).trim();
    if (!opts.pageTitle || firstHeading.toLowerCase() === opts.pageTitle.toLowerCase()) {
      i = 1;
      while (i < lines.length && lines[i].trim() === '') i++;
    }
  }

  let inCode = false;
  let codeLang = 'plaintext';
  let codeLines: string[] = [];

  const flushCode = () => {
    blocks.push({
      type: 'code',
      content: { text: codeLines.join('\n'), language: codeLang || 'plaintext' },
    });
    inCode = false;
    codeLang = 'plaintext';
    codeLines = [];
  };

  for (; i < lines.length; i++) {
    const line = lines[i];

    if (inCode) {
      if (line.trim().startsWith('```')) {
        flushCode();
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('```')) {
      inCode = true;
      codeLang = trimmed.slice(3).trim() || 'plaintext';
      codeLines = [];
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'divider', content: {} });
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push({ type: 'heading_3', content: { text: trimmed.slice(4).trim() } });
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ type: 'heading_2', content: { text: trimmed.slice(3).trim() } });
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ type: 'heading_1', content: { text: trimmed.slice(2).trim() } });
      continue;
    }

    const todoMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (todoMatch) {
      blocks.push({
        type: 'todo',
        content: { text: todoMatch[2], checked: todoMatch[1].toLowerCase() === 'x' },
      });
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
    if (bulletMatch) {
      blocks.push({ type: 'bullet_list', content: { text: bulletMatch[1] } });
      continue;
    }

    const numMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (numMatch) {
      blocks.push({ type: 'numbered_list', content: { text: numMatch[1] } });
      continue;
    }

    if (trimmed.startsWith('> ')) {
      const quoteText = trimmed.slice(2).trim();
      const emojiMatch = quoteText.match(/^([\u{1F300}-\u{1FAFF}💡⚠️📌✅❌🔥])\s+(.*)$/u);
      if (emojiMatch) {
        blocks.push({
          type: 'callout',
          content: { icon: emojiMatch[1], text: emojiMatch[2] },
        });
      } else {
        blocks.push({ type: 'quote', content: { text: quoteText } });
      }
      continue;
    }

    const linkMatch = trimmed.match(/^!?\[([^\]]*)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const href = linkMatch[2].trim();
      if (!/^https?:\/\//i.test(href)) {
        const resolved = resolveRelativeZipPath(opts.baseDir ?? '', href);
        if (!opts.knownAttachmentPaths || opts.knownAttachmentPaths.has(resolved)) {
          attachmentPaths.push(resolved);
          blocks.push({
            type: 'file',
            content: { file_id: null, _import_path: resolved },
          });
          continue;
        }
      }
    }

    blocks.push({ type: 'paragraph', content: { text: trimmed } });
  }

  if (inCode) {
    flushCode();
  }

  return { blocks, attachmentPaths };
}

export function buildNotionImportPlan(entries: Map<string, Uint8Array>): NotionImportPlan {
  const attachments = new Map<string, ImportedAttachment>();
  const mdFiles = new Map<string, string>();
  const csvFiles = new Map<string, string>();

  for (const [path, bytes] of entries.entries()) {
    const lower = path.toLowerCase();
    if (lower.endsWith('.md')) {
      mdFiles.set(path, strFromU8(bytes));
    } else if (lower.endsWith('.csv')) {
      csvFiles.set(path, strFromU8(bytes));
    } else {
      const name = path.split('/').pop() ?? 'attachment';
      attachments.set(path, {
        path,
        name,
        mimeType: guessMimeType(name),
        bytes,
      });
    }
  }

  const knownAttachmentPaths = new Set(attachments.keys());
  const consumedMdPaths = new Set<string>();
  const databases: ImportedDatabase[] = [];

  const csvPaths = [...csvFiles.keys()].sort();
  const seenDbKeys = new Set<string>();

  for (const csvPath of csvPaths) {
    const dir = csvPath.includes('/') ? csvPath.slice(0, csvPath.lastIndexOf('/')) : '';
    const fileName = csvPath.split('/').pop() ?? csvPath;
    const dbTitle = stripNotionId(fileName);
    const dbKey = `${dir}::${dbTitle.toLowerCase()}`;

    if (seenDbKeys.has(dbKey)) continue;
    seenDbKeys.add(dbKey);

    const rows = parseCsv(csvFiles.get(csvPath) ?? '');
    const { titleColumn, schema, mapRowProperties } = inferDatabaseSchemaFromRows(rows);

    const prefix = dir ? `${dir}/` : '';
    const rowMdByTitle = new Map<string, { path: string; text: string }>();
    for (const [mdPath, mdText] of mdFiles.entries()) {
      if (!mdPath.startsWith(prefix)) continue;
      const rel = mdPath.slice(prefix.length);
      if (!rel.includes('/')) continue;
      const folderName = rel.split('/')[0];
      if (stripNotionId(folderName).toLowerCase() === dbTitle.toLowerCase()) {
        const rowTitle = stripNotionId(mdPath.split('/').pop() ?? '');
        rowMdByTitle.set(rowTitle.toLowerCase(), { path: mdPath, text: mdText });
      }
    }

    const items: ImportedDatabaseItem[] = rows.map((row) => {
      const rawTitle = (row[titleColumn] ?? '').trim() || 'Untitled';
      const match = rowMdByTitle.get(rawTitle.toLowerCase());
      let blocks: ParsedBlockInput[] = [];
      let attachmentPaths: string[] = [];
      if (match) {
        consumedMdPaths.add(match.path);
        const baseDir = match.path.includes('/')
          ? match.path.slice(0, match.path.lastIndexOf('/'))
          : '';
        const parsed = parseNotionMarkdownToBlocks(match.text, {
          pageTitle: rawTitle,
          baseDir,
          knownAttachmentPaths,
        });
        blocks = parsed.blocks;
        attachmentPaths = parsed.attachmentPaths;
      }
      return {
        title: rawTitle,
        properties: mapRowProperties(row),
        blocks,
        attachmentPaths,
      };
    });

    databases.push({
      id: csvPath,
      title: dbTitle,
      parentPath: dir || null,
      schema,
      items,
    });
  }

  const pages: ImportedPage[] = [];
  const sortedMd = [...mdFiles.keys()].sort();

  for (const mdPath of sortedMd) {
    if (consumedMdPaths.has(mdPath)) continue;
    const baseDir = mdPath.includes('/') ? mdPath.slice(0, mdPath.lastIndexOf('/')) : '';
    const title = stripNotionId(mdPath.split('/').pop() ?? '');
    const parsed = parseNotionMarkdownToBlocks(mdFiles.get(mdPath) ?? '', {
      pageTitle: title,
      baseDir,
      knownAttachmentPaths,
    });

    pages.push({
      id: mdPath,
      title,
      path: mdPath,
      parentPath: baseDir || null,
      blocks: parsed.blocks,
      attachmentPaths: parsed.attachmentPaths,
    });
  }

  return { databases, pages, attachments };
}
