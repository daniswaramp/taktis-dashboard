'use client';

import { useRef, useState } from 'react';
import { Image as ImageIcon, Link2, MoveVertical, Trash2, Upload } from 'lucide-react';
import { COVER_PRESETS, resolveCoverStyle } from '@/lib/page-covers';
import { uploadFileViaSignedUrl } from '../FileBlock';

export interface PageCoverProps {
  pageId: string;
  coverUrl: string;
  coverPosition: number;
  readOnly?: boolean;
  onChangeCover: (coverUrl: string | null) => void;
  onChangePosition: (position: number) => void;
}

export function PageCover({
  pageId,
  coverUrl,
  coverPosition,
  readOnly = false,
  onChangeCover,
  onChangePosition,
}: PageCoverProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tab, setTab] = useState<'gallery' | 'upload' | 'link'>('gallery');
  const [linkInput, setLinkInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [repositioning, setRepositioning] = useState(false);
  const [draftPosition, setDraftPosition] = useState(coverPosition);
  const dragStartRef = useRef<{ y: number; startPos: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const displayPos = repositioning ? draftPosition : coverPosition;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!repositioning) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, startPos: draftPosition };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!repositioning || !dragStartRef.current) return;
    const dy = e.clientY - dragStartRef.current.y;
    const next = Math.max(0, Math.min(100, Math.round(dragStartRef.current.startPos - dy * 0.4)));
    setDraftPosition(next);
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const record = await uploadFileViaSignedUrl(file, { pageId });
      onChangeCover(`/api/v1/files/${record.id}/download`);
      setPickerOpen(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="group relative w-full select-none">
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={resolveCoverStyle(coverUrl, displayPos)}
        className={`relative h-[220px] w-full overflow-hidden sm:h-[270px] ${
          repositioning ? 'cursor-ns-resize' : ''
        }`}
      >
        {repositioning && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-scrim/20">
            <span className="rounded-md bg-paper/90 px-3 py-1 text-xs font-medium text-fg shadow-sm">
              Drag image to reposition
            </span>
          </div>
        )}

        {!readOnly && (
          <div
            className={`absolute bottom-3 right-4 z-10 flex items-center overflow-hidden rounded-md border border-line bg-paper/90 text-xs font-medium text-fg shadow-sm backdrop-blur-sm transition-opacity ${
              repositioning || pickerOpen
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            {repositioning ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onChangePosition(draftPosition);
                    setRepositioning(false);
                  }}
                  className="px-2.5 py-1 text-accent hover:bg-hover"
                >
                  Save position
                </button>
                <span className="h-4 w-px bg-line" aria-hidden />
                <button
                  type="button"
                  onClick={() => {
                    setDraftPosition(coverPosition);
                    setRepositioning(false);
                  }}
                  className="px-2.5 py-1 text-fg-secondary hover:bg-hover"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPickerOpen((v) => !v)}
                  className="px-2.5 py-1 hover:bg-hover"
                >
                  Change cover
                </button>
                <span className="h-4 w-px bg-line" aria-hidden />
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setDraftPosition(coverPosition);
                    setRepositioning(true);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 hover:bg-hover"
                >
                  <MoveVertical className="size-3.5" aria-hidden />
                  Reposition
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {pickerOpen && !readOnly && (
        <div
          role="dialog"
          aria-label="Change page cover"
          className="absolute right-4 top-full z-30 mt-2 w-80 rounded-lg border border-line bg-surface p-3 shadow-[var(--shadow-card-hover)]"
        >
          <div className="mb-3 flex items-center justify-between border-b border-line pb-2 text-xs">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'gallery', label: 'Gallery', Icon: ImageIcon },
                  { id: 'upload', label: 'Upload', Icon: Upload },
                  { id: 'link', label: 'Link', Icon: Link2 },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1 rounded px-2 py-1 font-medium ${
                    tab === id ? 'bg-active text-fg' : 'text-fg-secondary hover:bg-hover'
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeCover(null);
                setPickerOpen(false);
              }}
              className="flex items-center gap-1 rounded px-2 py-1 text-danger-fg hover:bg-danger-subtle"
              title="Remove cover"
            >
              <Trash2 className="size-3.5" aria-hidden />
              Remove
            </button>
          </div>

          {tab === 'gallery' && (
            <div className="grid grid-cols-4 gap-2">
              {COVER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  aria-label={preset.label}
                  onClick={() => {
                    onChangeCover(preset.id);
                    setPickerOpen(false);
                  }}
                  style={resolveCoverStyle(preset.id)}
                  className={`h-11 rounded-md border transition hover:scale-[1.03] ${
                    coverUrl === preset.id ? 'border-accent ring-2 ring-accent/40' : 'border-line'
                  }`}
                />
              ))}
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-2 py-2 text-center">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-md border border-line bg-bg px-3 py-2 text-xs font-medium text-fg hover:bg-hover disabled:opacity-50"
              >
                {uploading ? 'Uploading…' : 'Choose an image file'}
              </button>
              {uploadError && <p className="text-xs text-danger-fg">{uploadError}</p>}
            </div>
          )}

          {tab === 'link' && (
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = linkInput.trim();
                if (!trimmed) return;
                onChangeCover(trimmed);
                setLinkInput('');
                setPickerOpen(false);
              }}
            >
              <input
                type="url"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="Paste an image link…"
                className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2.5 py-1.5 text-xs text-fg outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover"
              >
                Submit
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
