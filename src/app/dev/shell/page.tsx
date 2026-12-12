import { notFound } from 'next/navigation';
import { ShellHarness } from './Harness';

export const metadata = { title: 'App shell (dev)' };

export default function ShellHarnessPage() {
  // Dev-only visual harness: never reachable in a production build.
  if (process.env.NODE_ENV === 'production') notFound();
  return <ShellHarness />;
}
