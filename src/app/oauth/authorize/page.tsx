'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';

function OAuthAuthorizeContent() {
  const params = useSearchParams();
  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';
  const state = params.get('state') ?? '';
  const scope = params.get('scope') ?? 'mcp';
  const codeChallenge = params.get('code_challenge') ?? '';
  const codeChallengeMethod = params.get('code_challenge_method') ?? '';

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleApprove = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          redirect_uri: redirectUri,
          state,
          scope,
          code_challenge: codeChallenge || undefined,
          code_challenge_method: codeChallengeMethod || undefined,
        }),
      });
      if (res.status === 401) {
        const currentUrl = window.location.pathname + window.location.search;
        window.location.href = `/login?next=${encodeURIComponent(currentUrl)}`;
        return;
      }
      const data = (await res.json()) as { redirect_to?: string; error?: string };
      if (!res.ok || !data.redirect_to) {
        setError(data.error ?? 'Failed to authorize client');
        setSubmitting(false);
        return;
      }
      window.location.href = data.redirect_to;
    } catch {
      setError('Network error while authorizing client');
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!redirectUri) {
      window.location.href = '/';
      return;
    }
    const target = new URL(redirectUri);
    target.searchParams.set('error', 'access_denied');
    if (state) target.searchParams.set('state', state);
    window.location.href = target.toString();
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-50 p-4">
      <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
          TAKTIS Workspace · MCP OAuth
        </p>
        <h1 className="mt-1 text-lg font-semibold text-neutral-900">
          Authorize AI Agent Access
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          An external MCP client is requesting access to your workspace pages, databases, and files.
        </p>

        <dl className="mt-4 space-y-2 rounded-lg border border-neutral-100 bg-neutral-50 p-3 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="font-medium text-neutral-500">Client ID</dt>
            <dd className="truncate font-mono text-neutral-800">{clientId || 'Missing'}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="font-medium text-neutral-500">Scope</dt>
            <dd className="font-mono text-neutral-800">{scope}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="font-medium text-neutral-500">Redirect URI</dt>
            <dd className="truncate font-mono text-neutral-800">{redirectUri || 'Missing'}</dd>
          </div>
        </dl>

        {error && (
          <p className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleDeny}
            disabled={submitting}
            className="rounded-lg border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
          >
            Deny
          </button>
          <button
            type="button"
            onClick={handleApprove}
            disabled={submitting || !clientId || !redirectUri}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {submitting ? 'Authorizing...' : 'Approve Access'}
          </button>
        </div>
      </div>
    </main>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-neutral-500">Loading...</div>}>
      <OAuthAuthorizeContent />
    </Suspense>
  );
}
