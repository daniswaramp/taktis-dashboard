/** Sample page used by the dev spike route and by the unit tests: one block of every BlockType. */
import type { BlockLike, RichTextSpan } from './blockDoc';

export function span(
  text: string,
  fmt: Partial<RichTextSpan['annotations']> & { href?: string } = {},
): RichTextSpan {
  const { href, ...annotations } = fmt;
  const out: RichTextSpan = {
    text,
    annotations: {
      bold: false,
      italic: false,
      underline: false,
      strikethrough: false,
      code: false,
      color: 'default',
      ...annotations,
    },
  };
  if (href) out.href = href;
  return out;
}

const RICH: RichTextSpan[] = [
  span('Target audiens: pemilik UMKM ritel di Jabodetabek. Nada komunikasi '),
  span('hangat, praktis, dan percaya diri', { bold: true }),
  span(' tanpa '),
  span('jargon teknis', { italic: true, underline: true }),
  span('. Lihat '),
  span('panduan merek', { href: 'https://example.com/brand', color: 'blue' }),
  span(' dan '),
  span('catatan', { code: true }),
  span(' ('),
  span('dihapus', { strikethrough: true, color: 'red_background' }),
  span(').'),
];

const RICH_TEXT = RICH.map((s) => s.text).join('');

export const SAMPLE_BLOCKS: BlockLike[] = [
  { id: '11111111-0000-4000-8000-000000000001', type: 'heading_1', content: { text: 'Brief Kreatif' } },
  {
    id: '11111111-0000-4000-8000-000000000002',
    type: 'paragraph',
    content: { text: RICH_TEXT },
    rich_text: RICH,
  },
  { id: '11111111-0000-4000-8000-000000000003', type: 'heading_2', content: { text: 'Rencana minggu ini' } },
  { id: '11111111-0000-4000-8000-000000000004', type: 'heading_3', content: { text: 'Prioritas' } },
  { id: '11111111-0000-4000-8000-000000000005', type: 'todo', content: { text: 'Finalisasi moodboard bersama klien', checked: true } },
  { id: '11111111-0000-4000-8000-000000000006', type: 'todo', content: { text: 'Kirim draf copy ke Rina', checked: false } },
  { id: '11111111-0000-4000-8000-000000000007', type: 'bullet_list', content: { text: 'Poin pertama' } },
  { id: '11111111-0000-4000-8000-000000000008', type: 'bullet_list', content: { text: 'Poin kedua' } },
  { id: '11111111-0000-4000-8000-000000000009', type: 'numbered_list', content: { text: 'Langkah satu' } },
  { id: '11111111-0000-4000-8000-00000000000a', type: 'numbered_list', content: { text: 'Langkah dua' } },
  { id: '11111111-0000-4000-8000-00000000000b', type: 'quote', content: { text: 'Desain adalah bagaimana sesuatu bekerja.' } },
  { id: '11111111-0000-4000-8000-00000000000c', type: 'callout', content: { text: 'Semua materi final disimpan di folder klien, bukan di chat.', icon: '💡' } },
  {
    id: '11111111-0000-4000-8000-00000000000d',
    type: 'toggle',
    content: { title: 'Catatan dari rapat kickoff', body: 'Klien setuju memakai palet biru tua.', open: false },
  },
  {
    id: '11111111-0000-4000-8000-00000000000e',
    type: 'code',
    content: { text: "const brief = 'ok';\nconsole.log(brief);", language: 'typescript' },
  },
  { id: '11111111-0000-4000-8000-00000000000f', type: 'divider', content: {} },
  {
    id: '11111111-0000-4000-8000-000000000017',
    type: 'table',
    content: { rows: [['Tugas', 'PIC'], ['Brief kreatif', 'Danis']], has_header: true },
  },
  {
    id: '11111111-0000-4000-8000-000000000010',
    type: 'kanban',
    content: {
      title: 'Project Board',
      columns: [
        { id: 'c1', title: 'To do', cards: [{ id: 'k1', title: 'Moodboard' }] },
        { id: 'c2', title: 'Done', cards: [] },
      ],
    },
  },
  {
    id: '11111111-0000-4000-8000-000000000011',
    type: 'reminder',
    content: { title: 'Review hasil uji iklan', due_at: '2026-12-12T09:00:00.000Z', completed: false, note: '' },
  },
  { id: '11111111-0000-4000-8000-000000000012', type: 'file', content: { file_id: '22222222-0000-4000-8000-000000000001' } },
  {
    id: '11111111-0000-4000-8000-000000000018',
    type: 'file_folder',
    content: {
      title: 'Marketing Assets',
      description: 'Pamphlets and campaign docs',
      view: 'grid',
      categories: ['Pamphlets', 'Docs'],
      items: [{ file_id: '22222222-0000-4000-8000-000000000001', category: 'Pamphlets' }],
    },
  },
  {
    id: '11111111-0000-4000-8000-000000000019',
    type: 'columns',
    content: {
      count: 2,
      widths: [50, 50],
      columns: [
        { id: 'c1', items: [{ id: 'ci1', type: 'text', text: 'Kolom kiri' }] },
        { id: 'c2', items: [{ id: 'ci2', type: 'todo', text: 'Checklist kanan', checked: false }] },
      ],
    },
  },
  { id: '11111111-0000-4000-8000-000000000013', type: 'child_page', content: { child_page_id: '33333333-0000-4000-8000-000000000001' } },
  {
    id: '11111111-0000-4000-8000-000000000014',
    type: 'database_view',
    content: { database_id: '44444444-0000-4000-8000-000000000001', view_id: null },
  },
  { id: '11111111-0000-4000-8000-000000000015', type: 'paragraph', content: { text: 'Baris pertama\nbaris kedua setelah hard break' } },
  { id: '11111111-0000-4000-8000-000000000016', type: 'paragraph', content: { text: '' } },
];
