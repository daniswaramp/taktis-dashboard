'use client';

import { useEffect, useRef, useState } from 'react';
import { Database, FileText, Globe, X } from 'lucide-react';

const PRESET_ICONS = [
  '📄', '📝', '📁', '🗂️', '📊', '🚀', '💡', '⚙️',
  '🌐', '🎯', '📌', '✅', '📦', '🔐', '🧠', '🔥',
  '🛞', '💼', '🗓️', '📈', '📣', '📚', '🧪', '🎨',
];

export function isIconImageUrl(icon: string | null | undefined): boolean {
  if (!icon) return false;
  return /^(https?:\/\/|data:image\/|\/)/i.test(icon.trim());
}

/** Formats a domain or image URL into a usable favicon URL, or returns null if invalid. */
export function resolveFaviconUrl(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\/.+\.(?:png|jpe?g|svg|ico|webp|avif)(?:\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    if (!url.hostname || !url.hostname.includes('.')) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

export function PageIcon({
  icon,
  isDatabase = false,
  size = 'sm',
}: {
  icon?: string | null;
  isDatabase?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [icon]);

  const boxCls =
    size === 'xs'
      ? 'h-3.5 w-3.5'
      : size === 'sm'
      ? 'h-4 w-4'
      : size === 'md'
      ? 'h-5 w-5'
      : size === 'lg'
      ? 'h-7 w-7'
      : 'h-14 w-14';

  const textCls =
    size === 'xs'
      ? 'text-xs'
      : size === 'sm'
      ? 'text-sm'
      : size === 'md'
      ? 'text-base'
      : size === 'lg'
      ? 'text-2xl'
      : 'text-[54px]';

  if (icon && isIconImageUrl(icon) && !imgError) {
    return (
      <img
        src={icon}
        alt=""
        onError={() => setImgError(true)}
        className={`${boxCls} shrink-0 rounded-[3px] object-contain`}
      />
    );
  }

  if (icon && !imgError) {
    return <span className={`shrink-0 leading-none ${textCls}`}>{icon}</span>;
  }

  return isDatabase ? (
    <Database className={`n-muted shrink-0 ${boxCls}`} />
  ) : (
    <FileText className={`n-muted shrink-0 ${boxCls}`} />
  );
}

export function PageIconPicker({
  icon,
  isDatabase = false,
  onChange,
  size = 'lg',
  title = 'Choose icon or favicon',
}: {
  icon: string | null | undefined;
  isDatabase?: boolean;
  onChange: (nextIcon: string | null) => void;
  size?: 'sm' | 'lg' | 'xl';
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [emojiInput, setEmojiInput] = useState('');
  const [siteInput, setSiteInput] = useState('');
  const [siteError, setSiteError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleApplySiteFavicon = () => {
    const resolved = resolveFaviconUrl(siteInput);
    if (!resolved) {
      setSiteError('Enter a valid domain (e.g. figma.com) or image URL');
      return;
    }
    setSiteError(null);
    onChange(resolved);
    setSiteInput('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title={title}
        aria-label={title}
        className={
          size === 'xl'
            ? 'btn-press flex h-[78px] w-[78px] items-center justify-center rounded-xl transition-transform hover:scale-[1.03]'
            : size === 'lg'
            ? 'btn-press n-border n-hover flex h-11 w-11 items-center justify-center rounded-lg border bg-sidebar/70 transition-colors'
            : 'btn-press n-border n-hover flex h-7 w-7 items-center justify-center rounded-[5px] border bg-surface/80'
        }
      >
        <PageIcon icon={icon} isDatabase={isDatabase} size={size} />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="anim-popover-in n-surface n-border absolute left-0 top-full z-50 mt-1.5 w-72 rounded-[8px] border p-3 shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="n-muted text-[11px] font-semibold uppercase tracking-wider">
              Page Icon &amp; Favicon
            </span>
            <div className="flex items-center gap-1">
              {icon && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                  className="n-muted n-hover rounded px-1.5 py-0.5 text-[11px]"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close icon picker"
                className="n-muted n-hover rounded p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-8 gap-1">
            {PRESET_ICONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onChange(emoji);
                  setOpen(false);
                }}
                className={`n-hover flex h-7 w-7 items-center justify-center rounded-[4px] text-base ${
                  icon === emoji ? 'ring-1 ring-accent bg-accent/10' : ''
                }`}
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="n-border mt-2.5 border-t pt-2.5">
            <label className="n-muted mb-1 block text-[11px] font-medium">Custom emoji</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={emojiInput}
                onChange={(e) => setEmojiInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && emojiInput.trim()) {
                    e.preventDefault();
                    onChange(emojiInput.trim());
                    setEmojiInput('');
                    setOpen(false);
                  }
                }}
                placeholder="Paste any emoji…"
                maxLength={12}
                className="n-border min-w-0 flex-1 rounded-[4px] border bg-transparent px-2 py-1 text-xs outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => {
                  if (!emojiInput.trim()) return;
                  onChange(emojiInput.trim());
                  setEmojiInput('');
                  setOpen(false);
                }}
                className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-[11px] font-medium"
              >
                Set
              </button>
            </div>
          </div>

          <div className="n-border mt-2.5 border-t pt-2.5">
            <label className="n-muted mb-1 flex items-center gap-1 text-[11px] font-medium">
              <Globe className="h-3 w-3" />
              <span>Website Favicon / Icon URL</span>
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={siteInput}
                onChange={(e) => {
                  setSiteInput(e.target.value);
                  if (siteError) setSiteError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplySiteFavicon();
                  }
                }}
                placeholder="e.g. taktis.id or icon URL"
                className="n-border min-w-0 flex-1 rounded-[4px] border bg-transparent px-2 py-1 text-xs outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={handleApplySiteFavicon}
                className="btn-press rounded-[4px] bg-accent px-2 py-1 text-[11px] font-medium text-on-accent hover:bg-accent-hover"
              >
                Use
              </button>
            </div>
            {siteError && <p className="mt-1 text-[11px] text-danger-fg">{siteError}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
