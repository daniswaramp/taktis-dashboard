import { strFromU8, unzipSync } from 'fflate';
import type { BlockType, DatabaseSchema, PropertyDefinition, PropertyOption } from './types';

const NOTION_ID_SUFFIX_RE = /(?:^|[\s_-]+)[0-9a-f]{32}$/i;
const NOTION_ALL_CSV_SUFFIX_RE = /(?:_all)?$/i;
const NOTION_RELATION_URL_RE = /^(.+?)\s+\(https?:\/\/(?:www\.)?notion\.so\/[^)]+\)$/i;
const NOTION_RELATION_LOCAL_RE = /^(.+?)\s+\([^()]*?(?:[0-9a-f]{32}|%20)[^()]*\.(?:md|csv)\)$/i;
const NOTION_RELATION_SIMPLE_RE = /^(.+?)\s+\([^()]+\.(?:md|csv)\)$/i;

export interface ParsedBlockInput {
  type: BlockType;
  content: Record<string, unknown>;
}

export interface ImportedDatabaseItem {
  title: string;
  sourcePath?: string;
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

/** Returns the single top-level root folder key for Notion imports so hierarchy stays at max 2 levels (page -> sub-page). */
export function pickFlatImportFolder(folderPath: string | null): { key: string; title: string } | null {
  if (!folderPath) return null;
  const segs = folderPath.split('/').filter(Boolean);
  if (segs.length === 0) return null;
  const meaningful =
    segs.find((s) => !/^private\s*&\s*shared$/i.test(stripNotionId(s))) ?? segs[0];
  const title = stripNotionId(meaningful);
  return {
    key: title.toLowerCase(),
    title,
  };
}

/** Normalizes a Notion archive path by stripping extensions and 32-char IDs from every segment. */
export function normalizeNotionPathKey(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
    .map((seg) => stripNotionId(seg).toLowerCase())
    .join('/');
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

function detectCsvDelimiter(text: string): ',' | ';' | '\t' {
  let comma = 0;
  let semi = 0;
  let tab = 0;
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\r' || ch === '\n') {
      if (comma + semi + tab > 0) break;
    } else if (ch === ',') {
      comma++;
    } else if (ch === ';') {
      semi++;
    } else if (ch === '\t') {
      tab++;
    }
  }

  if (comma === 0 && semi > 0 && semi >= tab) return ';';
  if (comma === 0 && tab > 0 && tab > semi) return '\t';
  return ',';
}

export function parseCsv(csvText: string): Array<Record<string, string>> {
  const text = csvText.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(text);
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
    } else if (ch === delimiter) {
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

  const seenHeaders = new Set<string>();
  const headers = nonEmpty[0].map((raw) => {
    const base = raw.trim();
    if (!base) return '';
    let unique = base;
    let suffix = 2;
    while (seenHeaders.has(unique)) {
      unique = `${base} (${suffix++})`;
    }
    seenHeaders.add(unique);
    return unique;
  });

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

/** Parses CSV text and also preserves clean column headers even when there are zero data rows. */
export function parseCsvWithHeaders(csvText: string): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const rows = parseCsv(csvText);
  if (rows.length > 0) {
    return { headers: Object.keys(rows[0]), rows };
  }
  const text = csvText.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '');
  if (!firstLine) return { headers: [], rows: [] };
  // Parse just header line by appending a dummy sentinel row so RFC-4180 quote handling still runs.
  const delimiter = detectCsvDelimiter(firstLine);
  const fakeRow = parseCsv(`${firstLine}\n${Array.from({ length: Math.max(1, firstLine.split(delimiter).length) }, () => '_').join(delimiter)}`);
  return { headers: fakeRow[0] ? Object.keys(fakeRow[0]) : [], rows: [] };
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

function cleanSingleNotionValue(trimmed: string): string {
  const urlMatch = trimmed.match(NOTION_RELATION_URL_RE);
  if (urlMatch) return urlMatch[1].trim();
  const localMatch = trimmed.match(NOTION_RELATION_LOCAL_RE) ?? trimmed.match(NOTION_RELATION_SIMPLE_RE);
  if (localMatch) return localMatch[1].trim();
  return trimmed;
}

function cleanNotionCellValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('(') && /\.(md|csv)\)|notion\.so\//i.test(trimmed)) {
    const parts = trimmed.split(/,\s+(?=[^,]*\((?:https?:\/\/|[^)]*\.(?:md|csv))\))/i);
    if (parts.length > 1) {
      return parts.map((p) => cleanSingleNotionValue(p.trim())).filter(Boolean).join(', ');
    }
  }
  return cleanSingleNotionValue(trimmed);
}

function parseCsvDateIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^\d+$/.test(trimmed)) return null;
  const direct = Date.parse(trimmed);
  if (!Number.isNaN(direct)) return new Date(direct).toISOString().slice(0, 10);

  // Notion exports date ranges like "Dec 8, 2026 -> Dec 15, 2026" or "December 8, 2026 → December 15, 2026".
  const rangeParts = trimmed.split(/\s*(?:→|->)\s*/);
  if (rangeParts.length === 2) {
    const endParsed = Date.parse(rangeParts[1].trim());
    if (!Number.isNaN(endParsed)) return new Date(endParsed).toISOString().slice(0, 10);
    const startParsed = Date.parse(rangeParts[0].trim());
    if (!Number.isNaN(startParsed)) return new Date(startParsed).toISOString().slice(0, 10);
  }
  return null;
}

function normalizeRowMatchKey(title: string): string {
  return title
    .normalize('NFC')
    .toLowerCase()
    .replace(/\[([^\]]+)\]/g, ' $1 ')
    .replace(/[/\\:.[\](),"'?!&_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferDatabaseSchemaFromRows(
  rows: Array<Record<string, string>>,
  fallbackHeaders?: string[]
): {
  titleColumn: string;
  schema: DatabaseSchema;
  mapRowProperties: (row: Record<string, string>) => Record<string, unknown>;
} {
  const columns =
    rows.length > 0 ? Object.keys(rows[0]) : (fallbackHeaders ?? []).filter(Boolean);
  if (columns.length === 0) {
    return {
      titleColumn: 'Name',
      schema: { properties: [] },
      mapRowProperties: () => ({}),
    };
  }

  const titleColumn =
    columns.find((c) => /^(name|title|task|project|nama|judul|item)$/i.test(c)) ?? columns[0];

  const usedIds = new Set<string>();
  const claimId = (preferred: string, fallbackBase: string): string => {
    const base = preferred || fallbackBase || `prop_${usedIds.size}`;
    let candidate = base;
    let idx = 2;
    while (usedIds.has(candidate)) {
      candidate = `${fallbackBase || base}_${idx++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const properties: PropertyDefinition[] = [];
  const mappers: Array<{ col: string; def: PropertyDefinition }> = [];

  for (const col of columns) {
    if (col === titleColumn) continue;
    const baseId = toPropId(col) || `prop_${properties.length}`;
    const values = rows
      .map((r) => cleanNotionCellValue(r[col] ?? ''))
      .filter(Boolean);
    const lowerCol = col.toLowerCase();

    const allDates =
      values.length > 0 && values.every((v) => parseCsvDateIso(v) !== null);
    const dateHeaderHint = /\b(date|due|deadline|tanggal|created|updated)\b/i.test(lowerCol);
    const allUrls =
      values.length > 0 &&
      values.every(
        (v) =>
          /^https?:\/\//i.test(v) ||
          (/^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(v) && /\b(url|link|website|href)\b/i.test(lowerCol))
      );

    let def: PropertyDefinition;
    if (
      values.length > 0 &&
      values.every((v) => /^(yes|no|true|false|checked|unchecked)$/i.test(v))
    ) {
      def = { id: claimId(baseId, baseId), name: col, type: 'checkbox' };
    } else if (allDates || (values.length === 0 && dateHeaderHint)) {
      const preferred =
        !usedIds.has('due_date') && /due|deadline|jatuh/i.test(lowerCol) ? 'due_date' : baseId;
      def = { id: claimId(preferred, baseId), name: col, type: 'date' };
    } else if (allUrls || (values.length === 0 && /\b(url|link|website|href)\b/i.test(lowerCol))) {
      def = { id: claimId(baseId, baseId), name: col, type: 'url' };
    } else if (
      values.length > 0 &&
      values.every((v) => Number.isFinite(Number(v)) && v !== '')
    ) {
      def = { id: claimId(baseId, baseId), name: col, type: 'number' };
    } else if (
      /tag|label|multi|tech|stack|tool|skill/i.test(lowerCol) ||
      (values.some((v) => v.includes(',')) &&
        values.every((v) => v.split(',').every((p) => p.trim().length <= 40)))
    ) {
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
      def = { id: claimId(baseId, baseId), name: col, type: 'multi_select', options };
    } else if (/status|state|stage/i.test(lowerCol)) {
      const unique = [...new Set(values)];
      const options: PropertyOption[] = unique.map((label, idx) => ({
        id: toOptionId(label),
        label,
        color: OPTION_COLORS[idx % OPTION_COLORS.length],
      }));
      const preferred = usedIds.has('status') ? baseId : 'status';
      def = { id: claimId(preferred, baseId), name: col, type: 'status', options };
    } else if (/priority|prioritas/i.test(lowerCol)) {
      const unique = [...new Set(values)];
      const options: PropertyOption[] = unique.map((label, idx) => ({
        id: toOptionId(label),
        label,
        color: OPTION_COLORS[idx % OPTION_COLORS.length],
      }));
      const preferred = usedIds.has('priority') ? baseId : 'priority';
      def = { id: claimId(preferred, baseId), name: col, type: 'priority', options };
    } else if (/assignee|owner|person|user|client|klien|pic/i.test(lowerCol)) {
      def = { id: claimId(baseId, baseId), name: col, type: 'person' };
    } else {
      const unique = [...new Set(values)];
      const hasRepeats = values.length > unique.length;
      const isShort = unique.every((u) => u.length <= 40);
      const isTextHint = /\b(note|notes|desc|description|summary|comment|detail|catatan|keterangan)\b/i.test(
        lowerCol
      );
      const isCategoryHint = /\b(type|category|kategori|tier|platform|source|role|group|jenis)\b/i.test(
        lowerCol
      );
      if (
        !isTextHint &&
        unique.length > 0 &&
        unique.length <= 12 &&
        isShort &&
        (hasRepeats || isCategoryHint)
      ) {
        def = {
          id: claimId(baseId, baseId),
          name: col,
          type: 'select',
          options: unique.map((label, idx) => ({
            id: toOptionId(label),
            label,
            color: OPTION_COLORS[idx % OPTION_COLORS.length],
          })),
        };
      } else {
        def = { id: claimId(baseId, baseId), name: col, type: 'person' };
      }
    }

    properties.push(def);
    mappers.push({ col, def });
  }

  const mapRowProperties = (row: Record<string, string>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const { col, def } of mappers) {
      const rawVal = cleanNotionCellValue(row[col] ?? '');
      if (!rawVal) continue;
      switch (def.type) {
        case 'checkbox':
          out[def.id] = /^(yes|true|checked)$/i.test(rawVal);
          break;
        case 'number': {
          const n = Number(rawVal);
          if (Number.isFinite(n)) out[def.id] = n;
          break;
        }
        case 'date': {
          const iso = parseCsvDateIso(rawVal);
          if (iso) out[def.id] = iso;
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
        case 'url': {
          const candidate = /^https?:\/\//i.test(rawVal) ? rawVal : `https://${rawVal}`;
          try {
            new URL(candidate);
            out[def.id] = candidate;
          } catch {
            // Skip invalid URLs in Notion CSV cells.
          }
          break;
        }
        default:
          out[def.id] = rawVal;
      }
    }
    return out;
  };

  return { titleColumn, schema: { properties }, mapRowProperties };
}

function resolveRelativeZipPath(baseDir: string, href: string): string {
  const rawHref = href
    .trim()
    .replace(/^<|>$/g, '')
    .split('#')[0]
    .split('?')[0]
    .replace(/\\([()_\[\]])/g, '$1');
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

function normalizeAttachmentPathKey(zipPath: string): string {
  const segs = zipPath
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .normalize('NFC')
    .split('/')
    .filter(Boolean);
  if (segs.length === 0) return '';
  const dirs = segs.slice(0, -1).map((d) => stripNotionId(d).toLowerCase());
  const file = segs[segs.length - 1].toLowerCase();
  return [...dirs, file].join('/');
}

function matchAttachmentPath(
  resolved: string,
  knownAttachmentPaths?: Set<string>,
  normalizedLookup?: Map<string, string>
): string | null {
  if (!knownAttachmentPaths) return resolved;
  if (knownAttachmentPaths.has(resolved)) return resolved;
  const normKey = normalizeAttachmentPathKey(resolved);
  const direct = normalizedLookup?.get(normKey);
  if (direct) return direct;

  // Fallback when Notion markdown omits parent folder IDs or links relative from a sibling sub-folder.
  const suffixSegs = normKey.split('/');
  const fileLower = suffixSegs[suffixSegs.length - 1];
  const parentLower = suffixSegs.length >= 2 ? suffixSegs[suffixSegs.length - 2] : null;
  if (parentLower && normalizedLookup) {
    const suffixTarget = `/${parentLower}/${fileLower}`;
    for (const [candidateKey, originalPath] of normalizedLookup.entries()) {
      if (candidateKey.endsWith(suffixTarget) || candidateKey === `${parentLower}/${fileLower}`) {
        return originalPath;
      }
    }
  }
  return null;
}

function extractLeadingEmoji(text: string): { icon: string; rest: string } | null {
  const m = text.match(/^([\u{1F300}-\u{1FAFF}💡⚠️📌✅❌🔥🎯📋🚀⚙️💼📁]+)\s*([\s\S]*)$/u);
  if (!m) return null;
  return { icon: m[1], rest: m[2] };
}

function stripInlineNotionLinkTargets(text: string): string {
  return text.replace(
    /\[([^\]]+)\]\(([^)\n]+?\.(?:md|csv))\)/gi,
    (_full, label: string) => label
  );
}

function buildCalloutFromAsideLines(rawLines: string[]): ParsedBlockInput | null {
  const nonEmpty = rawLines
    .map((l) => l.replace(/<br\s*\/?>/gi, '\n').trim())
    .filter(Boolean);
  if (nonEmpty.length === 0) return null;

  let icon = '💡';
  const bodyLines = [...nonEmpty];
  const firstEmoji = extractLeadingEmoji(bodyLines[0]);
  if (firstEmoji) {
    icon = Array.from(firstEmoji.icon)[0] ?? '💡';
    if (firstEmoji.rest.trim()) {
      bodyLines[0] = firstEmoji.rest.trim();
    } else {
      bodyLines.shift();
    }
  }

  return {
    type: 'callout',
    content: { icon, text: stripInlineNotionLinkTargets(bodyLines.join('\n').trim()) },
  };
}

export function parseNotionMarkdownToBlocks(
  markdown: string,
  opts: {
    pageTitle?: string;
    baseDir?: string;
    knownAttachmentPaths?: Set<string>;
    knownPageKeys?: Map<string, string>;
  } = {}
): { blocks: ParsedBlockInput[]; attachmentPaths: string[] } {
  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  for (let idx = 0; idx < rawLines.length; idx++) {
    const cur = rawLines[idx];
    const next = rawLines[idx + 1];
    if (
      next !== undefined &&
      /^!?\[[^\]]+\]$/.test(cur.trim()) &&
      /^\([^)]+\)$/.test(next.trim())
    ) {
      lines.push(`${cur.trim()}${next.trim()}`);
      idx++;
    } else {
      lines.push(cur);
    }
  }

  const blocks: ParsedBlockInput[] = [];
  const attachmentPaths: string[] = [];

  const normalizedAttachmentLookup = new Map<string, string>();
  if (opts.knownAttachmentPaths) {
    for (const attPath of opts.knownAttachmentPaths) {
      normalizedAttachmentLookup.set(normalizeAttachmentPathKey(attPath), attPath);
    }
  }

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
  let inAside = false;
  let asideLines: string[] = [];
  let inDetails = false;
  let detailsTitle = '';
  let detailsLines: string[] = [];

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

    if (inAside) {
      const closeIdx = trimmed.toLowerCase().indexOf('</aside>');
      if (closeIdx !== -1) {
        const before = trimmed.slice(0, closeIdx).trim();
        if (before) asideLines.push(before);
        const callout = buildCalloutFromAsideLines(asideLines);
        if (callout) blocks.push(callout);
        inAside = false;
        asideLines = [];
      } else {
        asideLines.push(line);
      }
      continue;
    }

    if (inDetails) {
      if (trimmed.toLowerCase().includes('</details>')) {
        const cleanBody = detailsLines
          .map((l) => l.replace(/<\/?summary>/gi, '').trim())
          .filter(Boolean)
          .join('\n');
        blocks.push({
          type: 'toggle',
          content: { title: detailsTitle || 'Details', body: cleanBody, open: false },
        });
        inDetails = false;
        detailsTitle = '';
        detailsLines = [];
        continue;
      }
      const summaryMatch = trimmed.match(/<summary>(.*?)<\/summary>/i);
      if (summaryMatch && !detailsTitle) {
        detailsTitle = summaryMatch[1].trim();
      } else if (!/^<\/?summary>$/i.test(trimmed)) {
        detailsLines.push(line);
      }
      continue;
    }

    if (!trimmed) continue;

    if (/^<aside>/i.test(trimmed)) {
      const closeIdx = trimmed.toLowerCase().indexOf('</aside>');
      if (closeIdx !== -1) {
        const inner = trimmed.slice(7, closeIdx).trim();
        const callout = buildCalloutFromAsideLines(inner ? [inner] : []);
        if (callout) blocks.push(callout);
      } else {
        inAside = true;
        asideLines = [];
        const initial = trimmed.slice(7).trim();
        if (initial) asideLines.push(initial);
      }
      continue;
    }

    if (/^<\/aside>$/i.test(trimmed)) {
      continue;
    }

    if (/^<details>/i.test(trimmed)) {
      inDetails = true;
      detailsTitle = '';
      detailsLines = [];
      const inlineSummary = trimmed.match(/<summary>(.*?)<\/summary>/i);
      if (inlineSummary) detailsTitle = inlineSummary[1].trim();
      continue;
    }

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

    const bulletAttachMatch = trimmed.match(/^[-*]\s+(!?)\[([^\]]*)\]\((.+)\)$/);
    if (bulletAttachMatch) {
      const isImg = bulletAttachMatch[1] === '!';
      const bulletLabel = bulletAttachMatch[2].trim();
      const href = bulletAttachMatch[3].trim();
      if (!/^https?:\/\//i.test(href)) {
        const resolved = resolveRelativeZipPath(opts.baseDir ?? '', href);
        if (!isImg && /\.(md|csv)$/i.test(resolved)) {
          const targetKey = opts.knownPageKeys?.get(normalizeNotionPathKey(resolved));
          if (targetKey) {
            blocks.push({
              type: 'child_page',
              content: {
                _import_page_path: targetKey,
                _label: bulletLabel || stripNotionId(resolved),
              },
            });
            continue;
          }
        }
        if (!/\.(md|csv)$/i.test(resolved)) {
          const matchedAtt = matchAttachmentPath(
            resolved,
            opts.knownAttachmentPaths,
            normalizedAttachmentLookup
          );
          if (matchedAtt) {
            attachmentPaths.push(matchedAtt);
            blocks.push({
              type: 'file',
              content: { file_id: null, _import_path: matchedAtt },
            });
            continue;
          }
        }
      }
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
    if (bulletMatch) {
      blocks.push({
        type: 'bullet_list',
        content: { text: stripInlineNotionLinkTargets(bulletMatch[1]) },
      });
      continue;
    }

    const numMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (numMatch) {
      blocks.push({ type: 'numbered_list', content: { text: numMatch[1] } });
      continue;
    }

    if (trimmed.startsWith('> ')) {
      const quoteText = trimmed.slice(2).trim();
      const emojiMatch = extractLeadingEmoji(quoteText);
      if (emojiMatch && emojiMatch.rest.trim()) {
        blocks.push({
          type: 'callout',
          content: { icon: Array.from(emojiMatch.icon)[0] ?? '💡', text: emojiMatch.rest.trim() },
        });
      } else {
        blocks.push({ type: 'quote', content: { text: quoteText } });
      }
      continue;
    }

    const linkMatch = trimmed.match(/^(!?)\[([^\]]*)\]\((.+)\)$/);
    if (linkMatch) {
      const isImage = linkMatch[1] === '!';
      const label = linkMatch[2].trim();
      const href = linkMatch[3].trim();
      if (!/^https?:\/\//i.test(href)) {
        const resolved = resolveRelativeZipPath(opts.baseDir ?? '', href);
        if (!isImage && /\.(md|csv)$/i.test(resolved)) {
          const targetKey = opts.knownPageKeys?.get(normalizeNotionPathKey(resolved));
          if (targetKey) {
            blocks.push({
              type: 'child_page',
              content: { _import_page_path: targetKey, _label: label || stripNotionId(resolved) },
            });
          } else {
            blocks.push({
              type: 'paragraph',
              content: { text: label || stripNotionId(resolved) },
            });
          }
          continue;
        }
        const matchedAtt = matchAttachmentPath(
          resolved,
          opts.knownAttachmentPaths,
          normalizedAttachmentLookup
        );
        if (matchedAtt) {
          attachmentPaths.push(matchedAtt);
          blocks.push({
            type: 'file',
            content: { file_id: null, _import_path: matchedAtt },
          });
          continue;
        }
      }
    }

    const cleanedText = stripInlineNotionLinkTargets(
      trimmed.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?aside>/gi, '').trim()
    );
    if (cleanedText) {
      blocks.push({ type: 'paragraph', content: { text: cleanedText } });
    }
  }

  if (inCode) {
    flushCode();
  }
  if (inAside) {
    const callout = buildCalloutFromAsideLines(asideLines);
    if (callout) blocks.push(callout);
  }
  if (inDetails && (detailsTitle || detailsLines.length > 0)) {
    blocks.push({
      type: 'toggle',
      content: { title: detailsTitle || 'Details', body: detailsLines.join('\n').trim(), open: false },
    });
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

  // Recover human titles for "Untitled" or bare-UUID Notion inline CSV databases from incoming markdown links.
  const csvLinkLabelHints = new Map<string, string>();
  for (const [mdPath, mdText] of mdFiles.entries()) {
    const mdDir = mdPath.includes('/') ? mdPath.slice(0, mdPath.lastIndexOf('/')) : '';
    const linkScanRe = /\[([^\]]+)\]\(([^)\n]+\.csv)\)/gi;
    let m: RegExpExecArray | null;
    while ((m = linkScanRe.exec(mdText)) !== null) {
      const label = m[1].replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      const target = resolveRelativeZipPath(mdDir, m[2]);
      if (label) {
        csvLinkLabelHints.set(target.toLowerCase(), label);
        const csvIdMatch = target.match(/([0-9a-f]{32})(?:_all)?\.csv$/i);
        if (csvIdMatch) csvLinkLabelHints.set(csvIdMatch[1].toLowerCase(), label);
      }
    }
  }

  // Prefer *_all.csv over filtered *.csv exports when both exist for the same database.
  const csvPaths = [...csvFiles.keys()].sort((a, b) => {
    const aAll = /_all\.csv$/i.test(a) ? 0 : 1;
    const bAll = /_all\.csv$/i.test(b) ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;
    return a.localeCompare(b);
  });

  const selectedCsvByKey = new Map<
    string,
    { csvPath: string; dir: string; dbTitle: string; headers: string[]; rows: Array<Record<string, string>> }
  >();

  for (const csvPath of csvPaths) {
    const dir = csvPath.includes('/') ? csvPath.slice(0, csvPath.lastIndexOf('/')) : '';
    const fileName = csvPath.split('/').pop() ?? csvPath;
    let dbTitle = stripNotionId(fileName);
    if (dbTitle === 'Untitled') {
      const csvIdMatch = fileName.match(/([0-9a-f]{32})(?:_all)?\.csv$/i);
      const hint =
        csvLinkLabelHints.get(csvPath.toLowerCase()) ??
        (csvIdMatch ? csvLinkLabelHints.get(csvIdMatch[1].toLowerCase()) : undefined);
      if (hint) dbTitle = hint;
    }
    const dbKey = `${normalizeNotionPathKey(dir)}::${dbTitle.toLowerCase()}::${csvPath.match(/([0-9a-f]{32})/i)?.[1]?.toLowerCase() ?? dbTitle.toLowerCase()}`;
    const { headers, rows: parsedRows } = parseCsvWithHeaders(csvFiles.get(csvPath) ?? '');

    const existing = selectedCsvByKey.get(dbKey);
    if (!existing || (existing.rows.length === 0 && parsedRows.length > 0)) {
      selectedCsvByKey.set(dbKey, { csvPath, dir, dbTitle, headers, rows: parsedRows });
    }
  }

  const knownPageKeys = new Map<string, string>();
  const pendingDbSpecs: Array<{
    csvPath: string;
    dir: string;
    dbTitle: string;
    headers: string[];
    rows: Array<Record<string, string>>;
    rowMdCandidates: Array<{ path: string; text: string; nameKey: string; headingKey: string }>;
  }> = [];

  for (const { csvPath, dir, dbTitle, headers, rows } of selectedCsvByKey.values()) {
    knownPageKeys.set(normalizeNotionPathKey(csvPath), csvPath);

    const normDirPrefix = normalizeNotionPathKey(dir);
    const dbNormTitle = normalizeRowMatchKey(dbTitle);
    const rowMdCandidates: Array<{ path: string; text: string; nameKey: string; headingKey: string }> = [];

    for (const [mdPath, mdText] of mdFiles.entries()) {
      const mdDir = mdPath.includes('/') ? mdPath.slice(0, mdPath.lastIndexOf('/')) : '';
      const mdTitle = stripNotionId(mdPath.split('/').pop() ?? '');

      if (
        normalizeNotionPathKey(mdDir) === normDirPrefix &&
        mdTitle.toLowerCase() === dbTitle.toLowerCase()
      ) {
        consumedMdPaths.add(mdPath);
        knownPageKeys.set(normalizeNotionPathKey(mdPath), csvPath);
        continue;
      }

      const mdNormDir = normalizeNotionPathKey(mdDir);
      const expectedSubPrefix = normDirPrefix
        ? `${normDirPrefix}/${dbTitle.toLowerCase()}`
        : dbTitle.toLowerCase();
      if (mdNormDir === expectedSubPrefix) {
        const firstLine = mdText.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
        const headingTitle = firstLine.startsWith('# ') ? firstLine.slice(2).trim() : '';
        rowMdCandidates.push({
          path: mdPath,
          text: mdText,
          nameKey: normalizeRowMatchKey(mdTitle),
          headingKey: headingTitle ? normalizeRowMatchKey(headingTitle) : '',
        });
        knownPageKeys.set(normalizeNotionPathKey(mdPath), csvPath);
      } else if (dbNormTitle && mdNormDir.startsWith(`${expectedSubPrefix}/`)) {
        knownPageKeys.set(normalizeNotionPathKey(mdPath), csvPath);
      }
    }

    pendingDbSpecs.push({ csvPath, dir, dbTitle, headers, rows, rowMdCandidates });
  }

  for (const mdPath of mdFiles.keys()) {
    if (!consumedMdPaths.has(mdPath)) {
      knownPageKeys.set(normalizeNotionPathKey(mdPath), mdPath);
    }
  }

  for (const spec of pendingDbSpecs) {
    const { csvPath, dir, dbTitle, headers, rows, rowMdCandidates } = spec;
    const { titleColumn, schema, mapRowProperties } = inferDatabaseSchemaFromRows(rows, headers);

    const usedCandidates = new Set<string>();
    const findMatchingRowMd = (rawTitle: string) => {
      const normTitle = normalizeRowMatchKey(rawTitle);
      if (!normTitle) return null;

      // Exact match on heading or sanitized filename first.
      const exact = rowMdCandidates.find(
        (c) => !usedCandidates.has(c.path) && (c.headingKey === normTitle || c.nameKey === normTitle)
      );
      if (exact) {
        usedCandidates.add(exact.path);
        return exact;
      }

      // Prefix match for Notion's ~50-char truncated markdown filenames.
      const prefixMatch = rowMdCandidates.find(
        (c) =>
          !usedCandidates.has(c.path) &&
          c.nameKey.length >= 16 &&
          (normTitle.startsWith(c.nameKey) || c.nameKey.startsWith(normTitle))
      );
      if (prefixMatch) {
        usedCandidates.add(prefixMatch.path);
        return prefixMatch;
      }
      return null;
    };

    const items: ImportedDatabaseItem[] = rows.map((row) => {
      const rawTitle = cleanNotionCellValue(row[titleColumn] ?? '') || 'Untitled';
      const match = findMatchingRowMd(rawTitle);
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
          knownPageKeys,
        });
        blocks = parsed.blocks;
        attachmentPaths = parsed.attachmentPaths;
      }
      return {
        title: rawTitle,
        sourcePath: match?.path,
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
  const sortedMd = [...mdFiles.keys()].sort((a, b) => {
    const depthDiff = a.split('/').length - b.split('/').length;
    return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
  });

  for (const mdPath of sortedMd) {
    if (consumedMdPaths.has(mdPath)) continue;
    const baseDir = mdPath.includes('/') ? mdPath.slice(0, mdPath.lastIndexOf('/')) : '';
    const title = stripNotionId(mdPath.split('/').pop() ?? '');
    const parsed = parseNotionMarkdownToBlocks(mdFiles.get(mdPath) ?? '', {
      pageTitle: title,
      baseDir,
      knownAttachmentPaths,
      knownPageKeys,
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

/** Builds an import plan directly from a standalone CSV file. */
export function buildCsvImportPlan(fileName: string, csvText: string): NotionImportPlan {
  const { headers, rows } = parseCsvWithHeaders(csvText);
  const dbTitle = stripNotionId(fileName);
  const { titleColumn, schema, mapRowProperties } = inferDatabaseSchemaFromRows(rows, headers);

  const items: ImportedDatabaseItem[] = rows.map((row) => ({
    title: cleanNotionCellValue(row[titleColumn] ?? '') || 'Untitled',
    properties: mapRowProperties(row),
    blocks: [],
    attachmentPaths: [],
  }));

  return {
    databases: [
      {
        id: fileName,
        title: dbTitle,
        parentPath: null,
        schema,
        items,
      },
    ],
    pages: [],
    attachments: new Map(),
  };
}
