'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

export const TOAST_DURATION_MS = 5000;
export const MAX_VISIBLE_TOASTS = 3;

export interface ToastOptions {
  message: string;
  /** Label of the optional action button, for example "Undo". */
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  /** Auto-dismiss delay in ms. Defaults to 5 seconds. */
  durationMs?: number;
}

interface ToastEntry extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    // Keep at most MAX_VISIBLE_TOASTS: the oldest one makes room for the new one.
    setToasts((prev) => [...prev, { ...options, id }].slice(-MAX_VISIBLE_TOASTS));
    return id;
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-relevant="additions text"
        className="pointer-events-none fixed bottom-4 left-4 z-[70] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} entry={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ entry, onDismiss }: { entry: ToastEntry; onDismiss: (id: number) => void }) {
  const duration = entry.durationMs ?? TOAST_DURATION_MS;
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(duration);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (paused) return;
    startedAtRef.current = Date.now();
    const timer = setTimeout(() => onDismiss(entry.id), remainingRef.current);
    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
    };
  }, [paused, entry.id, onDismiss]);

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="anim-toast-in pointer-events-auto flex items-center gap-3 rounded-lg border border-line-strong bg-surface py-2 pl-3.5 pr-2 text-[13px] text-fg shadow-[var(--shadow-card-hover)]"
    >
      <span className="min-w-0 flex-1 break-words">{entry.message}</span>
      {entry.actionLabel && (
        <button
          type="button"
          onClick={() => {
            onDismiss(entry.id);
            void entry.onAction?.();
          }}
          className="btn-press shrink-0 rounded-md px-2 py-1 text-[13px] font-semibold text-accent hover:bg-hover"
        >
          {entry.actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(entry.id)}
        aria-label="Dismiss notification"
        className="btn-press shrink-0 rounded-md p-1 text-fg-secondary hover:bg-hover hover:text-fg"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
