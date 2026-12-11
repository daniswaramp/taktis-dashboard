import { notFound } from 'next/navigation';
import { SpikeEditor } from '@/components/editor-spike/SpikeEditor';
import type { BlockLike } from '@/lib/editor/blockDoc';
import { SAMPLE_BLOCKS } from '@/lib/editor/sampleBlocks';

export const metadata = { title: 'Editor spike (dev)' };

/** `?blocks=1000` seeds a large page to feel typing latency and the save-op diff at scale. */
function buildLargePage(count: number): BlockLike[] {
  const out: BlockLike[] = [];
  for (let i = 0; i < count; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const kind = i % 10;
    if (kind === 0) out.push({ id, type: 'heading_2', content: { text: `Section ${i / 10 + 1}` } });
    else if (kind === 3) out.push({ id, type: 'todo', content: { text: `Task number ${i}`, checked: i % 20 === 3 } });
    else if (kind === 5) out.push({ id, type: 'bullet_list', content: { text: `A bullet point on line ${i}` } });
    else out.push({ id, type: 'paragraph', content: { text: `Paragraph ${i}: the quick brown fox jumps over the lazy dog.` } });
  }
  return out;
}

export default async function EditorSpikePage({ searchParams }: { searchParams: Promise<{ blocks?: string }> }) {
  // Dev-only prototype: never reachable in a production build.
  if (process.env.NODE_ENV === 'production') notFound();

  const { blocks } = await searchParams;
  const count = Number.parseInt(blocks ?? '', 10);
  const initial = Number.isFinite(count) && count > 0 ? buildLargePage(Math.min(count, 5000)) : SAMPLE_BLOCKS;
  return <SpikeEditor initialBlocks={initial} />;
}
