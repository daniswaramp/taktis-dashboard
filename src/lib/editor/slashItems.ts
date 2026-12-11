/** Slash-menu catalogue (pure data + filter, unit-testable). */
import { NODE } from './blockDoc';

export interface SlashItem {
  id: string;
  label: string;
  description: string;
  /** Markdown shortcut shown on the right, if any. */
  shortcut?: string;
  keywords: string[];
  /** 'divider' is a leaf node, everything else swaps/creates a textblock. */
  kind: { node: string; attrs?: Record<string, unknown> };
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'text', label: 'Text', description: 'Start writing with plain text', keywords: ['text', 'paragraph', 'p', 'plain'], kind: { node: NODE.paragraph } },
  { id: 'h1', label: 'Heading 1', description: 'Large section heading', shortcut: '#', keywords: ['h1', 'heading', 'title', 'big'], kind: { node: NODE.heading, attrs: { level: 1 } } },
  { id: 'h2', label: 'Heading 2', description: 'Medium section heading', shortcut: '##', keywords: ['h2', 'heading', 'subtitle'], kind: { node: NODE.heading, attrs: { level: 2 } } },
  { id: 'h3', label: 'Heading 3', description: 'Small section heading', shortcut: '###', keywords: ['h3', 'heading'], kind: { node: NODE.heading, attrs: { level: 3 } } },
  { id: 'todo', label: 'To-do list', description: 'Track tasks with a checklist', shortcut: '[]', keywords: ['todo', 'task', 'checkbox', 'check', 'checklist'], kind: { node: NODE.todo, attrs: { checked: false } } },
  { id: 'bullet', label: 'Bulleted list', description: 'Create a simple bulleted list', shortcut: '-', keywords: ['bullet', 'list', 'ul', 'unordered'], kind: { node: NODE.bullet } },
  { id: 'numbered', label: 'Numbered list', description: 'Create a list with numbering', shortcut: '1.', keywords: ['numbered', 'list', 'ol', 'ordered'], kind: { node: NODE.numbered } },
  { id: 'toggle', label: 'Toggle list', description: 'Collapsible section', keywords: ['toggle', 'collapse', 'accordion', 'details'], kind: { node: NODE.toggle, attrs: { open: false, body: '' } } },
  { id: 'quote', label: 'Quote', description: 'Capture a quote', shortcut: '>', keywords: ['quote', 'blockquote', 'cite'], kind: { node: NODE.quote } },
  { id: 'callout', label: 'Callout', description: 'Highlight key notes with an icon', keywords: ['callout', 'note', 'info', 'tip', 'alert'], kind: { node: NODE.callout, attrs: { icon: '💡' } } },
  { id: 'code', label: 'Code', description: 'Monospace code snippet', shortcut: '```', keywords: ['code', 'snippet', 'pre', 'mono'], kind: { node: NODE.code, attrs: { language: 'plaintext' } } },
  { id: 'divider', label: 'Divider', description: 'Visually divide blocks', shortcut: '---', keywords: ['divider', 'hr', 'line', 'rule', 'separator'], kind: { node: NODE.divider } },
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
