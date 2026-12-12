import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { NODE } from '@/lib/editor/blockDoc';
import type { Page } from '@/lib/types';

export type MentionSection = 'People' | 'Dates' | 'Pages';

export interface MentionItem {
  id: string;
  section: MentionSection;
  label: string;
  subtitle?: string;
  icon?: string;
  insertText: string;
  href: string;
}

/** Bridge between the ProseMirror mention suggestion plugin and the React menu. */
export interface MentionController {
  start(props: SuggestionProps<MentionItem, MentionItem>): void;
  update(props: SuggestionProps<MentionItem, MentionItem>): void;
  exit(): void;
  keyDown(props: SuggestionKeyDownProps): boolean;
}

const MENTION_PLUGIN_KEY = new PluginKey('mentionCommand');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function formatDisplayNameFromEmail(email: string): string {
  const local = email.split('@')[0]?.trim() ?? '';
  if (!local) return email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatMentionDate(date: Date): { display: string; iso: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const monthIdx = date.getMonth();
  const day = date.getDate();
  return {
    display: `${day} ${MONTHS[monthIdx]} ${year}`,
    iso: `${year}-${pad(monthIdx + 1)}-${pad(day)}`,
  };
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return d;
}

export function buildMentionItems(
  members: readonly string[],
  allPages: readonly Page[],
  query: string,
  now: Date = new Date(),
): MentionItem[] {
  const people: MentionItem[] = members.map((email) => {
    const displayName = formatDisplayNameFromEmail(email);
    return {
      id: `person:${email}`,
      section: 'People',
      label: displayName,
      subtitle: email,
      insertText: `@${displayName}`,
      href: `mailto:${email}`,
    };
  });

  const dates: MentionItem[] = (
    [
      { id: 'today', label: 'Today', offset: 0 },
      { id: 'tomorrow', label: 'Tomorrow', offset: 1 },
      { id: 'next-week', label: 'Next week', offset: 7 },
    ] as const
  ).map(({ id, label, offset }) => {
    const { display, iso } = formatMentionDate(addDays(now, offset));
    return {
      id: `date:${id}`,
      section: 'Dates',
      label,
      subtitle: display,
      icon: '📅',
      insertText: `📅 ${display}`,
      href: `#date:${iso}`,
    };
  });

  const pages: MentionItem[] = allPages
    .filter((p) => !p.archived)
    .map((p) => {
      const title = p.title || 'Untitled';
      const icon = p.icon || '📄';
      return {
        id: `page:${p.id}`,
        section: 'Pages',
        label: title,
        icon,
        insertText: `${icon} ${title}`,
        href: `#page:${p.id}`,
      };
    });

  const all = [...people, ...dates, ...pages];
  const q = query.trim().toLowerCase();
  if (!q) return all;

  return all.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      (item.subtitle?.toLowerCase().includes(q) ?? false) ||
      item.section.toLowerCase().includes(q),
  );
}

export function runMentionItem(editor: Editor, range: Range, item: MentionItem): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent([
      {
        type: 'text',
        text: item.insertText,
        marks: [{ type: 'link', attrs: { href: item.href } }],
      },
      {
        type: 'text',
        text: ' ',
      },
    ])
    .run();
}

export const MentionCommand = Extension.create<{
  controller: MentionController | null;
  getItems: ((query: string) => MentionItem[]) | null;
}>({
  name: 'mentionCommand',
  addOptions() {
    return {
      controller: null,
      getItems: null,
    };
  },
  addProseMirrorPlugins() {
    const ctrl = this.options.controller;
    const getItems = this.options.getItems;
    return [
      Suggestion<MentionItem, MentionItem>({
        pluginKey: MENTION_PLUGIN_KEY,
        editor: this.editor,
        char: '@',
        allowedPrefixes: null,
        items: ({ query }) => (getItems ? getItems(query) : []),
        allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== NODE.code,
        command: ({ editor, range, props }) => runMentionItem(editor, range, props),
        render: () => ({
          onStart: (p) => ctrl?.start(p),
          onUpdate: (p) => ctrl?.update(p),
          onExit: () => ctrl?.exit(),
          onKeyDown: (p) => ctrl?.keyDown(p) ?? false,
        }),
      }),
    ];
  },
});
