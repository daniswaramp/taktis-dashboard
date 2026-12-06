'use client';

import { useState } from 'react';
import type { KanbanCard, KanbanColumn, KanbanContent } from '@/lib/types';

export function normalizeKanbanContent(raw: Record<string, unknown> | undefined): KanbanContent {
  const title = typeof raw?.title === 'string' ? raw.title : 'Board';
  const rawCols = Array.isArray(raw?.columns) ? raw.columns : [];
  const columns: KanbanColumn[] = rawCols.map((col, colIdx) => {
    const c = (col && typeof col === 'object' ? col : {}) as Record<string, unknown>;
    const colId = typeof c.id === 'string' && c.id ? c.id : `col-${colIdx}`;
    const colTitle = typeof c.title === 'string' ? c.title : 'Column';
    const rawCards = Array.isArray(c.cards) ? c.cards : [];
    const cards: KanbanCard[] = rawCards.map((card, cardIdx) => {
      const k = (card && typeof card === 'object' ? card : {}) as Record<string, unknown>;
      return {
        id: typeof k.id === 'string' && k.id ? k.id : `card-${colIdx}-${cardIdx}`,
        title: typeof k.title === 'string' ? k.title : '',
        description: typeof k.description === 'string' ? k.description : undefined,
        tags: Array.isArray(k.tags)
          ? k.tags.filter((t): t is string => typeof t === 'string')
          : undefined,
        due_date: typeof k.due_date === 'string' || k.due_date === null ? k.due_date : undefined,
      };
    });
    return { id: colId, title: colTitle, cards };
  });

  return { title, columns };
}

export function createDefaultKanbanContent(): KanbanContent {
  return {
    title: 'Project Board',
    columns: [
      { id: crypto.randomUUID(), title: 'To Do', cards: [] },
      { id: crypto.randomUUID(), title: 'In Progress', cards: [] },
      { id: crypto.randomUUID(), title: 'Done', cards: [] },
    ],
  };
}

interface KanbanBlockProps {
  content: Record<string, unknown>;
  onChange: (updated: KanbanContent) => void;
}

export function KanbanBlock({ content, onChange }: KanbanBlockProps) {
  const board = normalizeKanbanContent(content);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [newCardDrafts, setNewCardDrafts] = useState<Record<string, string>>({});
  const [draggedCard, setDraggedCard] = useState<{ fromColId: string; cardId: string } | null>(null);

  const emit = (next: KanbanContent) => {
    onChange(next);
  };

  const handleBoardTitleChange = (title: string) => {
    emit({ ...board, title });
  };

  const handleAddColumn = () => {
    const nextCol: KanbanColumn = {
      id: crypto.randomUUID(),
      title: `Column ${board.columns.length + 1}`,
      cards: [],
    };
    emit({ ...board, columns: [...board.columns, nextCol] });
  };

  const handleRenameColumn = (colId: string, title: string) => {
    emit({
      ...board,
      columns: board.columns.map((c) => (c.id === colId ? { ...c, title } : c)),
    });
  };

  const handleDeleteColumn = (colId: string) => {
    emit({
      ...board,
      columns: board.columns.filter((c) => c.id !== colId),
    });
  };

  const handleAddCard = (colId: string) => {
    const draftTitle = (newCardDrafts[colId] ?? '').trim();
    const card: KanbanCard = {
      id: crypto.randomUUID(),
      title: draftTitle || 'New task',
      description: '',
      due_date: null,
    };
    emit({
      ...board,
      columns: board.columns.map((c) =>
        c.id === colId ? { ...c, cards: [...c.cards, card] } : c
      ),
    });
    setNewCardDrafts((prev) => ({ ...prev, [colId]: '' }));
    if (!draftTitle) {
      setEditingCardId(card.id);
    }
  };

  const handleUpdateCard = (colId: string, cardId: string, patch: Partial<KanbanCard>) => {
    emit({
      ...board,
      columns: board.columns.map((c) =>
        c.id === colId
          ? {
              ...c,
              cards: c.cards.map((card) => (card.id === cardId ? { ...card, ...patch } : card)),
            }
          : c
      ),
    });
  };

  const handleDeleteCard = (colId: string, cardId: string) => {
    if (editingCardId === cardId) {
      setEditingCardId(null);
    }
    emit({
      ...board,
      columns: board.columns.map((c) =>
        c.id === colId ? { ...c, cards: c.cards.filter((card) => card.id !== cardId) } : c
      ),
    });
  };

  const handleMoveCard = (fromColId: string, toColId: string, cardId: string) => {
    if (fromColId === toColId) return;
    let movedCard: KanbanCard | null = null;
    const withoutCard = board.columns.map((c) => {
      if (c.id !== fromColId) return c;
      const found = c.cards.find((card) => card.id === cardId) ?? null;
      if (found) movedCard = found;
      return { ...c, cards: c.cards.filter((card) => card.id !== cardId) };
    });
    if (!movedCard) return;

    const targetCard = movedCard;
    emit({
      ...board,
      columns: withoutCard.map((c) =>
        c.id === toColId ? { ...c, cards: [...c.cards, targetCard] } : c
      ),
    });
  };

  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={board.title}
          onChange={(e) => handleBoardTitleChange(e.target.value)}
          placeholder="Board title"
          aria-label="Kanban board title"
          className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-0.5 text-sm font-semibold text-neutral-900 outline-none focus:bg-white focus:ring-1 focus:ring-neutral-300"
        />
        <button
          type="button"
          onClick={handleAddColumn}
          className="rounded border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
        >
          + Add column
        </button>
      </div>

      {board.columns.length === 0 ? (
        <div className="rounded border border-dashed border-neutral-200 bg-white py-6 text-center text-xs text-neutral-400">
          No columns yet. Click &ldquo;+ Add column&rdquo; to start.
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {board.columns.map((col, colIdx) => {
            const prevCol = colIdx > 0 ? board.columns[colIdx - 1] : null;
            const nextCol = colIdx < board.columns.length - 1 ? board.columns[colIdx + 1] : null;

            return (
              <div
                key={col.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedCard) {
                    handleMoveCard(draggedCard.fromColId, col.id, draggedCard.cardId);
                    setDraggedCard(null);
                  }
                }}
                className="flex w-64 shrink-0 flex-col rounded-md border border-neutral-200 bg-white p-2.5"
              >
                <div className="mb-2 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={col.title}
                    onChange={(e) => handleRenameColumn(col.id, e.target.value)}
                    aria-label="Column title"
                    className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-xs font-semibold uppercase tracking-wide text-neutral-700 outline-none focus:bg-neutral-50 focus:ring-1 focus:ring-neutral-300"
                  />
                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium text-neutral-500">
                    {col.cards.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteColumn(col.id)}
                    title="Delete column"
                    aria-label="Delete column"
                    className="rounded px-1 text-xs text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                  >
                    ×
                  </button>
                </div>

                <div className="flex flex-1 flex-col gap-2">
                  {col.cards.map((card) => {
                    const isEditing = editingCardId === card.id;
                    return (
                      <div
                        key={card.id}
                        draggable={!isEditing}
                        onDragStart={() => setDraggedCard({ fromColId: col.id, cardId: card.id })}
                        className="rounded border border-neutral-200 bg-neutral-50/50 p-2 text-xs"
                      >
                        {isEditing ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={card.title}
                              onChange={(e) =>
                                handleUpdateCard(col.id, card.id, { title: e.target.value })
                              }
                              placeholder="Card title"
                              className="w-full rounded border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-neutral-900 outline-none focus:border-neutral-400"
                            />
                            <textarea
                              value={card.description ?? ''}
                              onChange={(e) =>
                                handleUpdateCard(col.id, card.id, { description: e.target.value })
                              }
                              placeholder="Description (optional)"
                              rows={2}
                              className="w-full resize-y rounded border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-700 outline-none focus:border-neutral-400"
                            />
                            <div className="flex items-center gap-1.5">
                              <label className="text-[11px] text-neutral-500">Due:</label>
                              <input
                                type="date"
                                value={card.due_date ? card.due_date.slice(0, 10) : ''}
                                onChange={(e) =>
                                  handleUpdateCard(col.id, card.id, {
                                    due_date: e.target.value || null,
                                  })
                                }
                                className="flex-1 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] text-neutral-700 outline-none focus:border-neutral-400"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <label className="text-[11px] text-neutral-500">Tags:</label>
                              <input
                                type="text"
                                value={(card.tags ?? []).join(', ')}
                                onChange={(e) =>
                                  handleUpdateCard(col.id, card.id, {
                                    tags: e.target.value
                                      .split(',')
                                      .map((t) => t.trim())
                                      .filter(Boolean),
                                  })
                                }
                                placeholder="tag1, tag2"
                                className="flex-1 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] text-neutral-700 outline-none focus:border-neutral-400"
                              />
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setEditingCardId(null)}
                                className="rounded bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-neutral-800"
                              >
                                Done
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-start justify-between gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingCardId(card.id)}
                                className="text-left font-medium text-neutral-900 hover:underline"
                              >
                                {card.title || 'Untitled card'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCard(col.id, card.id)}
                                title="Delete card"
                                aria-label="Delete card"
                                className="shrink-0 px-1 text-neutral-400 hover:text-neutral-700"
                              >
                                ×
                              </button>
                            </div>
                            {card.description && (
                              <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-[11px] text-neutral-500">
                                {card.description}
                              </p>
                            )}
                            {card.due_date && (
                              <p className="mt-1 text-[11px] text-neutral-500">
                                Due {card.due_date.slice(0, 10)}
                              </p>
                            )}
                            {card.tags && card.tags.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {card.tags.map((tag, idx) => (
                                  <span
                                    key={`${tag}-${idx}`}
                                    className="rounded bg-neutral-200/70 px-1.5 py-0.5 text-[10px] text-neutral-700"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="mt-2 flex items-center justify-between gap-1 border-t border-neutral-200/70 pt-1.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!prevCol}
                              onClick={() => prevCol && handleMoveCard(col.id, prevCol.id, card.id)}
                              title="Move left"
                              aria-label="Move card left"
                              className="rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] text-neutral-600 hover:bg-neutral-100 disabled:opacity-30"
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              disabled={!nextCol}
                              onClick={() => nextCol && handleMoveCard(col.id, nextCol.id, card.id)}
                              title="Move right"
                              aria-label="Move card right"
                              className="rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] text-neutral-600 hover:bg-neutral-100 disabled:opacity-30"
                            >
                              →
                            </button>
                          </div>

                          <select
                            aria-label="Move card to column"
                            value={col.id}
                            onChange={(e) => handleMoveCard(col.id, e.target.value, card.id)}
                            className="max-w-[7.5rem] rounded border border-neutral-200 bg-white px-1 py-0.5 text-[11px] text-neutral-600 outline-none"
                          >
                            {board.columns.map((target) => (
                              <option key={target.id} value={target.id}>
                                {target.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2 flex gap-1">
                  <input
                    type="text"
                    value={newCardDrafts[col.id] ?? ''}
                    onChange={(e) =>
                      setNewCardDrafts((prev) => ({ ...prev, [col.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCard(col.id);
                      }
                    }}
                    placeholder="+ Add card..."
                    className="min-w-0 flex-1 rounded border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-800 outline-none focus:border-neutral-400 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddCard(col.id)}
                    className="rounded border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
                  >
                    Add
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
