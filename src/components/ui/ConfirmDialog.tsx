'use client';

import { useEffect, useRef } from 'react';

interface ConfirmDialogProps {
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Small destructive-action dialog. Esc and the backdrop cancel; focus starts on Cancel. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="anim-backdrop-in absolute inset-0 bg-scrim/40" onClick={onCancel} aria-hidden="true" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={description ? 'confirm-dialog-desc' : undefined}
        className="anim-modal-in relative w-full max-w-[340px] rounded-xl border border-line-strong bg-surface p-5 shadow-[var(--shadow-card-hover)]"
      >
        <h2 id="confirm-dialog-title" className="text-[15px] font-semibold text-fg">
          {title}
        </h2>
        {description && (
          <p id="confirm-dialog-desc" className="mt-1.5 text-[13px] text-fg-secondary">
            {description}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="btn-press rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-fg hover:bg-hover disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="btn-press rounded-md bg-danger-fg px-3 py-1.5 text-[13px] font-medium text-on-danger hover:bg-danger-fg/90 disabled:opacity-60"
          >
            {busy ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
