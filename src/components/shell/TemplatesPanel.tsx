'use client';

import { useEffect, useRef } from 'react';
import { LayoutTemplate, Plus } from 'lucide-react';
import type { Page } from '@/lib/types';
import { PageIcon } from '../PageIconPicker';

/** Popover above the sidebar's Templates item: open a template, use it, or create a new one. */
export function TemplatesPanel({
  templates,
  onClose,
  onOpenTemplate,
  onUseTemplate,
  onCreateTemplate,
  triggerRef,
  className = '',
}: {
  templates: Page[];
  onClose: () => void;
  onOpenTemplate: (templateId: string) => void;
  onUseTemplate: (templateId: string) => void;
  onCreateTemplate: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef?.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [onClose, triggerRef]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Templates"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
          triggerRef?.current?.focus();
        }
      }}
      className={`anim-modal-in flex max-h-[min(60vh,420px)] w-[320px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl bg-surface text-fg shadow-popover ${className}`}
    >
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="text-[13px] font-semibold">Templates</h2>
        <button
          type="button"
          onClick={onCreateTemplate}
          className="btn-press inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New template
        </button>
      </div>
      <div className="min-h-[72px] flex-1 overflow-y-auto p-1.5">
        {templates.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-3 py-7 text-center">
            <LayoutTemplate className="h-6 w-6 text-fg-tertiary" aria-hidden="true" />
            <p className="text-[13.5px] font-medium">No templates yet</p>
            <p className="text-xs text-fg-secondary">Create a template or save any page as one.</p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {templates.map((tpl) => (
              <li key={tpl.id} className="flex items-center gap-1 rounded-md hover:bg-hover focus-within:bg-hover">
                <button
                  type="button"
                  onClick={() => onOpenTemplate(tpl.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                >
                  <PageIcon icon={tpl.icon} size="sm" />
                  <span className="truncate">{tpl.title || 'Untitled'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUseTemplate(tpl.id)}
                  aria-label={`Use template ${tpl.title || 'Untitled'}`}
                  className="btn-press mr-1 shrink-0 rounded-md border border-line px-2 py-0.5 text-[12px] font-medium text-fg outline-none hover:bg-active focus-visible:ring-2 focus-visible:ring-accent/50"
                >
                  Use
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
