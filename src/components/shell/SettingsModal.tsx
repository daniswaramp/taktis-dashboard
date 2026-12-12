'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, KeyRound, Lock, Monitor, Moon, Palette, Plug, Settings, Sun, Trash2, X } from 'lucide-react';
import { getBrowserClient } from '@/lib/supabase-browser';
import { THEME_OPTIONS, type ThemeSetting } from '@/lib/theme';
import type { ApiKeyRecord, OAuthClientRecord } from '@/lib/types';
import { useTheme } from '../ui/useTheme';

export type SettingsTab = 'snippets' | 'appearance' | 'keys' | 'oauth' | 'password';

const THEME_ICONS: Record<ThemeSetting, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

/**
 * Settings dialog. "Connections / MCP" (first tab) holds the MCP URLs, config snippets and REST
 * docs; API keys, OAuth 2.1 clients and the password live in the other tabs.
 */
export function SettingsModal({
  open,
  initialTab = 'snippets',
  userEmail,
  onClose,
  onError,
}: {
  open: boolean;
  initialTab?: SettingsTab;
  userEmail: string;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const setShellError = (message: string | null) => {
    if (message) onError(message);
  };
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(initialTab);
  const { setting: themeSetting, resolved: resolvedTheme, setTheme } = useTheme();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [oauthClients, setOauthClients] = useState<OAuthClientRecord[]>([]);
  const [newOAuthName, setNewOAuthName] = useState('');
  const [newOAuthRedirects, setNewOAuthRedirects] = useState('');
  const [createdOAuthCreds, setCreatedOAuthCreds] = useState<{
    client_id: string;
    client_secret: string | null;
  } | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [keysLoading, setKeysLoading] = useState(false);
  const [origin, setOrigin] = useState('https://your-workspace.vercel.app');
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setKeysLoading(true);
    try {
      const [keysRes, oauthRes] = await Promise.all([fetch('/api/v1/keys'), fetch('/api/v1/oauth/clients')]);
      if (!keysRes.ok) {
        throw new Error('Failed to load API keys');
      }
      const data = (await keysRes.json()) as { keys: ApiKeyRecord[] };
      setApiKeys(data.keys);
      if (oauthRes.ok) {
        const oData = (await oauthRes.json()) as { clients: OAuthClientRecord[] };
        setOauthClients(oData.clients ?? []);
      } else {
        const errData = (await oauthRes.json().catch(() => ({}))) as { error?: string };
        setOauthError(errData.error ?? `Failed to load OAuth clients (HTTP ${oauthRes.status})`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load API keys');
    } finally {
      setKeysLoading(false);
    }
  }, [onError]);

  // Reset transient state and reload every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setOrigin(window.location.origin);
    setSettingsTab(initialTab);
    setCreatedRawKey(null);
    setCreatedOAuthCreds(null);
    setOauthError(null);
    setPasswordError(null);
    setPasswordSuccess(false);
    void load();
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => previous?.focus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);


  const handleCreateOAuthClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOAuthName.trim()) return;
    setKeysLoading(true);
    setOauthError(null);
    try {
      const redirectUris = newOAuthRedirects
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/v1/oauth/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newOAuthName.trim(), redirect_uris: redirectUris }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          client: OAuthClientRecord;
          client_secret: string | null;
        };
        setOauthClients((prev) => [data.client, ...prev]);
        setCreatedOAuthCreds({
          client_id: data.client.client_id,
          client_secret: data.client_secret,
        });
        setNewOAuthName('');
        setNewOAuthRedirects('');
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setOauthError(errData.error ?? `Failed to create OAuth client (HTTP ${res.status})`);
      }
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'Failed to create OAuth client');
    } finally {
      setKeysLoading(false);
    }
  };

  const handleRevokeOAuthClient = async (id: string) => {
    const res = await fetch(`/api/v1/oauth/clients/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setOauthClients((prev) => prev.filter((c) => c.id !== id));
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newKeyName.trim();
    if (!trimmed) return;

    setKeysLoading(true);
    try {
      const res = await fetch('/api/v1/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        throw new Error('Failed to create API key');
      }
      const data = (await res.json()) as { key: ApiKeyRecord; raw: string };
      setApiKeys((prev) => [data.key, ...prev]);
      setCreatedRawKey(data.raw);
      setNewKeyName('');
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setKeysLoading(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    try {
      const res = await fetch(`/api/v1/keys/${keyId}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error('Failed to revoke API key');
      }
      setApiKeys((prev) => prev.filter((k) => k.id !== keyId));
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to revoke API key');
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      // Clipboard API unavailable.
    }
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'second-brain': {
          type: 'http',
          url: `${origin}/api/mcp`,
          headers: {
            Authorization: `Bearer ${createdRawKey ?? 'sb_YOUR_API_KEY'}`,
          },
        },
      },
    },
    null,
    2
  );

  const restSnippet = `curl -H "Authorization: Bearer ${createdRawKey ?? 'sb_YOUR_API_KEY'}" ${origin}/api/v1/openapi.json`;

  if (!open) return null;

  return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          tabIndex={-1}
          ref={dialogRef}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 p-4"
        >
          <div className="anim-modal-in n-surface n-border flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[8px] border shadow-2xl">
            <div className="n-border flex items-center justify-between border-b px-5 py-3">
              <div>
                <h2 className="text-[14px] font-semibold">Settings</h2>
                <p className="n-muted text-[11.5px]">
                  {userEmail} · v{process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="btn-press n-muted n-hover rounded-[4px] p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div role="tablist" aria-label="Settings sections" className="n-border flex gap-4 overflow-x-auto border-b px-5">
              {(
                [
                  { id: 'snippets', label: 'Connections / MCP', icon: Plug },
                  { id: 'appearance', label: 'Appearance', icon: Palette },
                  { id: 'keys', label: 'API keys', icon: KeyRound },
                  { id: 'oauth', label: 'OAuth 2.1 clients', icon: Lock },
                  { id: 'password', label: 'Password', icon: Settings },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = settingsTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSettingsTab(t.id)}
                    className={`relative inline-flex items-center gap-1.5 py-2.5 text-[13px] ${
                      active ? 'font-medium' : 'n-muted'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                    {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-current" />}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {settingsTab === 'appearance' && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-fg">Theme</h3>
                    <p className="mt-1 text-xs text-fg-secondary">
                      Choose how Taktis Workspace looks on this device. Currently using{' '}
                      <span className="font-medium text-fg">{resolvedTheme}</span> mode.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Theme">
                    {THEME_OPTIONS.map((option) => {
                      const Icon = THEME_ICONS[option.value];
                      const active = themeSetting === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setTheme(option.value)}
                          className={`flex items-center justify-between rounded-lg border px-3.5 py-3 text-left transition-colors ${
                            active
                              ? 'border-accent bg-active text-fg'
                              : 'border-line bg-surface text-fg-secondary hover:bg-hover hover:text-fg'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="text-sm font-medium">{option.label}</span>
                          </span>
                          {active && <Check className="h-4 w-4 text-accent" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {settingsTab === 'keys' && (
                <>
                  <form onSubmit={(e) => void handleCreateApiKey(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      placeholder="Key label (e.g. Claude Desktop MCP)"
                      required
                      className="n-border min-w-0 flex-1 rounded-[4px] border bg-transparent px-3 py-1.5 text-sm outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      disabled={keysLoading || !newKeyName.trim()}
                      className="btn-press rounded-[4px] bg-accent px-4 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                    >
                      Create key
                    </button>
                  </form>

                  {createdRawKey && (
                    <div className="rounded-[4px] border border-warning-line bg-warning-subtle p-3 text-fg">
                      <p className="text-xs font-semibold text-warning">
                        Copy your new API key now — it will not be shown again:
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <code className="min-w-0 flex-1 overflow-x-auto rounded border border-warning-line bg-surface px-2.5 py-1.5 font-mono text-xs">
                          {createdRawKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyToClipboard(createdRawKey, 'key')}
                          className="btn-press inline-flex shrink-0 items-center gap-1 rounded bg-fg px-3 py-1.5 text-xs font-medium text-bg"
                        >
                          {copiedLabel === 'key' ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedLabel === 'key' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {keysLoading && apiKeys.length === 0 ? (
                    <p className="n-muted">Loading keys…</p>
                  ) : apiKeys.length === 0 ? (
                    <p className="n-muted">No API keys created yet.</p>
                  ) : (
                    <div className="n-border divide-y rounded-[4px] border">
                      {apiKeys.map((k) => (
                        <div key={k.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="font-medium">{k.name}</p>
                            <p className="n-muted text-[11px]">
                              <span className="font-mono">{k.key_prefix}…</span> · Created{' '}
                              {new Date(k.created_at).toLocaleDateString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRevokeApiKey(k.id)}
                            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-danger/30 px-2.5 py-1 text-[11px] font-medium text-danger-fg hover:bg-danger-subtle"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {settingsTab === 'oauth' && (
                <>
                  <div className="n-border space-y-1.5 rounded-[4px] border p-2.5 text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="n-muted truncate">
                        <strong className="text-fg">MCP URL (Claude / AGY):</strong>{' '}
                        <code className="font-mono">{origin}/api/mcp</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(`${origin}/api/mcp`, 'mcp_url')}
                        className="btn-press n-border n-hover inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px]"
                      >
                        {copiedLabel === 'mcp_url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'mcp_url' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="n-muted truncate">
                        <strong className="text-fg">MCP URL (Gemini Web):</strong>{' '}
                        <code className="font-mono">{origin}/api/mcp/gemini</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(`${origin}/api/mcp/gemini`, 'mcp_gemini_url')}
                        className="btn-press n-border n-hover inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px]"
                      >
                        {copiedLabel === 'mcp_gemini_url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'mcp_gemini_url' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="n-muted text-[11px]">
                      OAuth Discovery (metadata only): <code className="font-mono">{origin}/.well-known/oauth-protected-resource</code>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setOauthError(null);
                          setNewOAuthName((prev) => prev.trim() || 'Gemini Web');
                          setNewOAuthRedirects(
                            'https://vertexaisearch.cloud.google.com/*, https://oauth-redirect.googleusercontent.com/r/*, https://oauth-redirect-sandbox.googleusercontent.com/r/*, https://gemini.google.com/*'
                          );
                        }}
                        className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-[11px] font-medium"
                      >
                        Use Gemini Web preset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOauthError(null);
                          setNewOAuthName((prev) => prev.trim() || 'Claude & Antigravity');
                          setNewOAuthRedirects(
                            'https://claude.ai/api/mcp/auth_callback, https://claude.com/api/mcp/auth_callback, http://localhost/*, http://127.0.0.1/*'
                          );
                        }}
                        className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-[11px] font-medium"
                      >
                        Use Claude / AGY preset
                      </button>
                    </div>
                  </div>
                  <form
                    onSubmit={(e) => void handleCreateOAuthClient(e)}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                  >
                    <input
                      type="text"
                      value={newOAuthName}
                      onChange={(e) => setNewOAuthName(e.target.value)}
                      placeholder="Client name (e.g. Claude Web)"
                      required
                      className="n-border rounded-[4px] border bg-transparent px-3 py-1.5 text-xs outline-none focus:border-accent"
                    />
                    <input
                      type="text"
                      value={newOAuthRedirects}
                      onChange={(e) => setNewOAuthRedirects(e.target.value)}
                      placeholder="Redirect URIs (comma-separated)"
                      className="n-border rounded-[4px] border bg-transparent px-3 py-1.5 text-xs outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      disabled={keysLoading || !newOAuthName.trim()}
                      className="btn-press rounded-[4px] bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                    >
                      Create OAuth Client
                    </button>
                  </form>

                  {oauthError && (
                    <p className="rounded-[4px] border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger-fg">
                      {oauthError}
                    </p>
                  )}

                  {createdOAuthCreds && (
                    <div className="space-y-2 rounded-[4px] border border-warning-line bg-warning-subtle p-3 text-xs text-fg">
                      <p className="font-semibold text-warning">
                        Copy your OAuth credentials now — the secret will not be shown again:
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <code className="truncate font-mono text-[11px]">
                          client_id: {createdOAuthCreds.client_id}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyToClipboard(createdOAuthCreds.client_id, 'oauth_id')}
                          className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-warning-line bg-surface px-2 py-0.5 text-[11px] font-medium hover:bg-warning/15"
                        >
                          {copiedLabel === 'oauth_id' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedLabel === 'oauth_id' ? 'Copied' : 'Copy ID'}</span>
                        </button>
                      </div>
                      {createdOAuthCreds.client_secret && (
                        <div className="flex items-center justify-between gap-2">
                          <code className="truncate font-mono text-[11px]">
                            client_secret: {createdOAuthCreds.client_secret}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(createdOAuthCreds.client_secret!, 'oauth_secret')
                            }
                            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-warning-line bg-surface px-2 py-0.5 text-[11px] font-medium hover:bg-warning/15"
                          >
                            {copiedLabel === 'oauth_secret' ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedLabel === 'oauth_secret' ? 'Copied' : 'Copy Secret'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {oauthClients.length > 0 && (
                    <div className="n-border divide-y rounded-[4px] border">
                      {oauthClients.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <p className="font-medium">{c.name}</p>
                            <p className="n-muted truncate font-mono text-[11px]">{c.client_id}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRevokeOAuthClient(c.id)}
                            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-danger/30 px-2.5 py-1 text-[11px] font-medium text-danger-fg hover:bg-danger-subtle"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {settingsTab === 'snippets' && (
                <div className="space-y-4">
                  <p className="n-muted text-[12px]">
                    Connect AI agents (Claude, Gemini, Antigravity) to this workspace over MCP, or call the REST API
                    directly. Create an API key in the <strong className="text-fg">API keys</strong> tab, or register an
                    OAuth client in <strong className="text-fg">OAuth 2.1 clients</strong>.
                  </p>
                  <div className="n-border n-muted space-y-1 rounded-[4px] border p-3 text-[11.5px]">
                    <p>
                      <strong className="text-fg">Claude / Antigravity MCP URL:</strong>{' '}
                      <code className="font-mono">{origin}/api/mcp</code>{' '}
                      (alias: <code className="font-mono">{origin}/mcp</code>)
                    </p>
                    <p>
                      <strong className="text-fg">Gemini Web MCP URL:</strong>{' '}
                      <code className="font-mono">{origin}/api/mcp/gemini</code>{' '}
                      (or <code className="font-mono">{origin}/api/mcp</code> with an OAuth client named &ldquo;Gemini Web&rdquo;)
                    </p>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold">Streamable HTTP MCP Config (`/api/mcp`)</span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(mcpSnippet, 'mcp')}
                        className="n-muted inline-flex items-center gap-1 font-medium hover:opacity-80"
                      >
                        {copiedLabel === 'mcp' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'mcp' ? 'Copied' : 'Copy JSON'}</span>
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-[4px] bg-code p-3 font-mono text-[11px] text-code-fg">
                      {mcpSnippet}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold">REST OpenAPI (`/api/v1/openapi.json`)</span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(restSnippet, 'rest')}
                        className="n-muted inline-flex items-center gap-1 font-medium hover:opacity-80"
                      >
                        {copiedLabel === 'rest' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'rest' ? 'Copied' : 'Copy curl'}</span>
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-[4px] bg-code p-3 font-mono text-[11px] text-code-fg">
                      {restSnippet}
                    </pre>
                  </div>
                </div>
              )}

              {settingsTab === 'password' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPasswordError(null);
                    setPasswordSuccess(false);
                    if (newPassword.length < 8) {
                      setPasswordError('Password must be at least 8 characters.');
                      return;
                    }
                    if (newPassword !== confirmPassword) {
                      setPasswordError('Passwords do not match.');
                      return;
                    }
                    setPasswordSaving(true);
                    try {
                      const supabase = getBrowserClient();
                      const { error } = await supabase.auth.updateUser({ password: newPassword });
                      if (error) {
                        setPasswordError(error.message);
                        return;
                      }
                      setPasswordSuccess(true);
                      setNewPassword('');
                      setConfirmPassword('');
                    } catch (err) {
                      setPasswordError(err instanceof Error ? err.message : 'Failed to update password');
                    } finally {
                      setPasswordSaving(false);
                    }
                  }}
                  className="max-w-sm space-y-3"
                >
                  <div>
                    <label className="mb-1 block text-xs font-medium">New password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="n-border w-full rounded-[4px] border bg-transparent px-3 py-2 text-sm outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Confirm new password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat new password"
                      className="n-border w-full rounded-[4px] border bg-transparent px-3 py-2 text-sm outline-none focus:border-accent"
                    />
                  </div>
                  {passwordError && (
                    <p className="rounded bg-danger-subtle px-3 py-2 text-xs text-danger-fg">{passwordError}</p>
                  )}
                  {passwordSuccess && (
                    <p className="rounded bg-success-subtle px-3 py-2 text-xs text-success">
                      Password updated. You can use it next time you sign in.
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={passwordSaving}
                    className="btn-press rounded-[4px] bg-accent px-4 py-2 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                  >
                    {passwordSaving ? 'Updating…' : 'Update password'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
  );
}
