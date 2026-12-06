import { redirect } from 'next/navigation';
import { UnauthorizedScreen, WorkspaceShell } from '@/components/WorkspaceShell';
import { requireSessionAuth } from '@/lib/auth';
import { HttpError } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let actor: string | null = null;
  let authStatus: number | null = null;
  let unexpectedError: string | null = null;

  try {
    const auth = await requireSessionAuth(new Request('http://localhost'));
    actor = auth.actor;
  } catch (err) {
    if (err instanceof HttpError) {
      authStatus = err.status;
    } else {
      unexpectedError = err instanceof Error ? err.message : 'Failed to verify workspace session';
    }
  }

  if (authStatus === 401) {
    redirect('/login');
  }

  if (authStatus === 403) {
    return <UnauthorizedScreen />;
  }

  if (unexpectedError || !actor) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-neutral-50 p-6">
        <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-8 shadow-sm">
          <h1 className="text-lg font-semibold text-neutral-900">Workspace configuration error</h1>
          <p className="mt-2 text-sm text-neutral-600">
            {unexpectedError ?? 'Unable to verify authentication session.'}
          </p>
        </div>
      </main>
    );
  }

  return <WorkspaceShell userEmail={actor} />;
}
