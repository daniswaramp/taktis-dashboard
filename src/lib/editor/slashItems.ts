/** Slash-menu catalogue (pure data + filter, unit-testable). */
import { NODE } from './blockDoc';

export interface SlashItem {
  id: string;
  label: string;
  description: string;
  group?: 'Basic blocks' | 'Layout' | 'Database' | 'Embeds';
  /** Markdown shortcut shown on the right, if any. */
  shortcut?: string;
  keywords: string[];
  /** 'divider' and 'atomBlock' are leaf nodes; everything else swaps/creates a textblock. */
  kind: { node: string; attrs?: Record<string, unknown> };
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'text', label: 'Text', description: 'Start writing with plain text', keywords: ['text', 'paragraph', 'p', 'plain'], kind: { node: NODE.paragraph } },
  { id: 'h1', label: 'Heading 1', description: 'Large section heading', shortcut: '#', keywords: ['h1', 'heading', 'title', 'big'], kind: { node: NODE.heading, attrs: { level: 1 } } },
  { id: 'h2', label: 'Heading 2', description: 'Medium section heading', shortcut: '##', keywords: ['h2', 'heading', 'subtitle'], kind: { node: NODE.heading, attrs: { level: 2 } } },
  { id: 'h3', label: 'Heading 3', description: 'Small section heading', shortcut: '###', keywords: ['h3', 'heading'], kind: { node: NODE.heading, attrs: { level: 3 } } },
  { id: 'todo', label: 'To-do list', description: 'Track tasks with a checklist', shortcut: '[]', keywords: ['todo', 'task', 'checkbox', 'check', 'checklist'], kind: { node: NODE.todo, attrs: { checked: false } } },
  { id: 'table', label: 'Table', description: 'Simple table on the page', group: 'Basic blocks', keywords: ['table', 'grid', 'rows', 'columns'], kind: { node: NODE.atom, attrs: { blockType: 'table', content: { rows: [['Name', 'Status', 'Notes'], ['', '', '']], has_header: true } } } },
  { id: 'bullet', label: 'Bulleted list', description: 'Create a simple bulleted list', shortcut: '-', keywords: ['bullet', 'list', 'ul', 'unordered'], kind: { node: NODE.bullet } },
  { id: 'numbered', label: 'Numbered list', description: 'Create a list with numbering', shortcut: '1.', keywords: ['numbered', 'list', 'ol', 'ordered'], kind: { node: NODE.numbered } },
  { id: 'toggle', label: 'Toggle list', description: 'Collapsible section', keywords: ['toggle', 'collapse', 'accordion', 'details'], kind: { node: NODE.toggle, attrs: { open: false, body: '' } } },
  { id: 'quote', label: 'Quote', description: 'Capture a quote', shortcut: '>', keywords: ['quote', 'blockquote', 'cite'], kind: { node: NODE.quote } },
  { id: 'callout', label: 'Callout', description: 'Highlight key notes with an icon', keywords: ['callout', 'note', 'info', 'tip', 'alert'], kind: { node: NODE.callout, attrs: { icon: '💡' } } },
  { id: 'code', label: 'Code', description: 'Monospace code snippet', shortcut: '```', keywords: ['code', 'snippet', 'pre', 'mono'], kind: { node: NODE.code, attrs: { language: 'plaintext' } } },
  { id: 'divider', label: 'Divider', description: 'Visually divide blocks', group: 'Basic blocks', shortcut: '---', keywords: ['divider', 'hr', 'line', 'rule', 'separator'], kind: { node: NODE.divider } },
  {
    id: 'col_1',
    label: '1 Column',
    description: 'Single-column content container',
    group: 'Layout',
    keywords: ['column', '1 column', 'one column', 'container', 'splitter', 'layout'],
    kind: {
      node: NODE.atom,
      attrs: {
        blockType: 'columns',
        content: { count: 1, widths: [100], columns: [{ id: 'col-1', items: [] }] },
      },
    },
  },
  {
    id: 'col_2',
    label: '2 Columns',
    description: 'Two-column resizable side-by-side splitter',
    group: 'Layout',
    keywords: ['columns', '2 columns', 'two columns', 'split', 'splitter', 'side by side', 'layout'],
    kind: {
      node: NODE.atom,
      attrs: {
        blockType: 'columns',
        content: {
          count: 2,
          widths: [50, 50],
          columns: [
            { id: 'col-1', items: [] },
            { id: 'col-2', items: [] },
          ],
        },
      },
    },
  },
  {
    id: 'col_3',
    label: '3 Columns',
    description: 'Three-column resizable side-by-side splitter',
    group: 'Layout',
    keywords: ['columns', '3 columns', 'three columns', 'split', 'splitter', 'grid', 'layout'],
    kind: {
      node: NODE.atom,
      attrs: {
        blockType: 'columns',
        content: {
          count: 3,
          widths: [33.34, 33.33, 33.33],
          columns: [
            { id: 'col-1', items: [] },
            { id: 'col-2', items: [] },
            { id: 'col-3', items: [] },
          ],
        },
      },
    },
  },
  { id: 'database_view', label: 'Table / Database', description: 'Inline database view', group: 'Database', keywords: ['database', 'table', 'view', 'board', 'inline'], kind: { node: NODE.atom, attrs: { blockType: 'database_view', content: { database_id: '', view_id: null } } } },
  { id: 'kanban', label: 'Kanban board', description: 'Track cards across columns', group: 'Database', keywords: ['kanban', 'board', 'cards', 'columns'], kind: { node: NODE.atom, attrs: { blockType: 'kanban', content: { title: 'Board', columns: [{ id: 'todo', title: 'To do', cards: [] }, { id: 'doing', title: 'In progress', cards: [] }, { id: 'done', title: 'Done', cards: [] }] } } } },
  { id: 'file', label: 'File / Upload', description: 'Attach a file or document', group: 'Embeds', keywords: ['file', 'upload', 'attachment', 'pdf', 'image'], kind: { node: NODE.atom, attrs: { blockType: 'file', content: { file_id: null } } } },
  { id: 'file_folder', label: 'File folder / Gallery', description: 'Organize multiple images, PDFs & docs in grid or list', group: 'Embeds', keywords: ['folder', 'directory', 'category', 'gallery', 'files', 'pamphlet', 'pdf', 'media', 'documents', 'photos'], kind: { node: NODE.atom, attrs: { blockType: 'file_folder', content: { title: 'File Folder', description: '', view: 'grid', categories: [], items: [] } } } },
  { id: 'reminder', label: 'Reminder', description: 'Set a task reminder with due date', group: 'Embeds', keywords: ['reminder', 'alarm', 'due', 'date'], kind: { node: NODE.atom, attrs: { blockType: 'reminder', content: { title: '', due_at: null, completed: false, note: '' } } } },
  { id: 'child_page', label: 'Sub-page', description: 'Embed a link to a sub-page', group: 'Embeds', keywords: ['page', 'subpage', 'child', 'link'], kind: { node: NODE.atom, attrs: { blockType: 'child_page', content: { title: 'Untitled' } } } },
];

/** Case-insensitive; label prefix first, then label substring, then keywords. */
export function filterSlashItems(items: readonly SlashItem[], query: string): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  const score = (item: SlashItem): number => {
    const label = item.label.toLowerCase();
    if (label.startsWith(q)) return 0;
    if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    if (item.keywords.some((k) => k.startsWith(q))) return 2;
    if (label.includes(q) || item.keywords.some((k) => k.includes(q))) return 3;
    return -1;
  };
  return items
    .map((item, i) => ({ item, s: score(item), i }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.item);
}
