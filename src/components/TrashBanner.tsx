'use client';

import { useState } from 'react';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface TrashBannerProps {
  onRestore: () => void | Promise<void>;
  onDeleteForever: () => void | Promise<void>;
  busy?: boolean;
}

/** Full-width notice shown above a page that is in Trash. */
export function TrashBanner({ onRestore, onDeleteForever, busy = false }: TrashBannerProps) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-danger/30 bg-danger-subtle px-4 py-2.5 text-[13px] text-danger-fg"
    >
      <span className="font-medium">This page is in Trash.</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onRestore()}
          className="btn-press rounded-md border border-danger/40 bg-surface px-2.5 py-1 text-xs font-medium text-fg hover:bg-hover disabled:opacity-60"
        >
          Restore page
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(true)}
          className="btn-press rounded-md bg-danger-fg px-2.5 py-1 text-xs font-medium text-on-danger hover:bg-danger-fg/90 disabled:opacity-60"
        >
          Delete from Trash
        </button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Delete permanently?"
          description="This cannot be undone."
          confirmLabel="Delete permanently"
          busy={busy}
          onConfirm={async () => {
            await onDeleteForever();
            setConfirming(false);
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
