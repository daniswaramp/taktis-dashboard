'use client';

import React from 'react';

const INLINE_TOKEN_RE =
  /(\[[^\]]+\]\((?:[^()\n]+|\([^()\n]*\))+\)|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|~~[^~\n]+~~|`[^`\n]+`|\*[^*\n]+\*)/g;

export interface MarkdownRenderOptions {
  onNavigateLink?: (target: string, label: string) => void;
}

function cleanNotionText(raw: string): string {
  return raw.replace(/<\/?aside[^>]*>/gi, '').trim();
}

export function hasMarkdownSyntax(text: string): boolean {
  return /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|`[^`\n]+`|\*[^*\n]+\*|\[[^\]]+\]\([^)\n]+\)|<\/?aside[^>]*>)/i.test(
    text
  );
}

/** Renders inline Markdown formatting (**bold**, *italic*, ~~strike~~, `code`, [label](href)). */
export function renderInlineMarkdown(
  rawText: string,
  opts: MarkdownRenderOptions = {}
): React.ReactNode {
  const text = rawText.replace(/<\/?aside[^>]*>/gi, '');
  const nodes: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  const re = new RegExp(INLINE_TOKEN_RE.source, 'g');

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(((?:[^()\n]+|\([^()\n]*\))+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        const innerLabel = hasMarkdownSyntax(label) ? renderInlineMarkdown(label, opts) : label;
        if (/^https?:\/\//i.test(href)) {
          nodes.push(
            <a
              key={`a-${key++}`}
              href={href}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="underline decoration-neutral-400 underline-offset-2 hover:text-[#2383E2]"
            >
              {innerLabel}
            </a>
          );
        } else if (opts.onNavigateLink) {
          nodes.push(
            <button
              key={`nl-${key++}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                opts.onNavigateLink?.(href, label);
              }}
              className="inline underline decoration-neutral-400 underline-offset-2 hover:text-[#2383E2]"
            >
              {innerLabel}
            </button>
          );
        } else {
          nodes.push(
            <span key={`lbl-${key++}`} className="font-medium underline decoration-neutral-300 underline-offset-2">
              {innerLabel}
            </span>
          );
        }
      }
    } else if (token.startsWith('***') && token.endsWith('***')) {
      nodes.push(
        <strong key={`bi-${key++}`} className="font-bold italic">
          {token.slice(3, -3)}
        </strong>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-bold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={`s-${key++}`} className="line-through opacity-75">
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${key++}`}
          className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.88em] text-rose-700 dark:bg-neutral-800 dark:text-rose-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i-${key++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

/** Renders full multi-line Markdown documents (headings, lists, code, quotes, GFM tables) cleanly. */
export function renderMarkdownDocument(
  markdown: string,
  opts: MarkdownRenderOptions = {}
): React.ReactNode {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let key = 0;
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed || /^<\/?aside[^>]*>$/i.test(trimmed)) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || 'code';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      elements.push(
        <div key={`code-${key++}`} className="my-2 overflow-hidden rounded-[6px] border border-neutral-800 bg-neutral-900 text-neutral-100">
          <div className="border-b border-neutral-800 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-neutral-400">
            {lang}
          </div>
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
            {codeLines.join('\n')}
          </pre>
        </div>
      );
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(<hr key={`hr-${key++}`} className="n-border my-3 border-t" />);
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = cleanNotionText(headingMatch[2]);
      const cls =
        level === 1
          ? 'mt-3 mb-1.5 text-lg font-bold'
          : level === 2
          ? 'mt-2.5 mb-1 text-base font-semibold'
          : 'mt-2 mb-1 text-sm font-semibold';
      elements.push(
        <p key={`h-${key++}`} className={cls}>
          {renderInlineMarkdown(content, opts)}
        </p>
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      elements.push(
        <blockquote key={`q-${key++}`} className="n-border my-2 border-l-2 pl-3 text-xs italic opacity-85">
          {renderInlineMarkdown(quoteLines.join('\n'), opts)}
        </blockquote>
      );
      continue;
    }

    // GFM Markdown Table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|/.test(lines[i + 1].trim())
    ) {
      const parseRow = (line: string) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      elements.push(
        <div key={`tbl-${key++}`} className="n-border my-2 overflow-x-auto rounded-[4px] border">
          <table className="min-w-full border-collapse text-left text-xs">
            <thead>
              <tr className="n-border border-b bg-neutral-50/70 dark:bg-neutral-800/50">
                {headers.map((h, idx) => (
                  <th key={idx} className="n-border border-r px-2.5 py-1.5 font-semibold last:border-r-0">
                    {renderInlineMarkdown(h, opts)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="n-border border-b last:border-b-0">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="n-border border-r px-2.5 py-1.5 last:border-r-0">
                      {renderInlineMarkdown(r[cIdx] ?? '', opts)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Bullet / checklist
    if (/^[-*+]\s+/.test(trimmed)) {
      const listItems: Array<{ text: string; checked?: boolean }> = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const lineText = lines[i].trim().replace(/^[-*+]\s+/, '');
        const todoMatch = lineText.match(/^\[([ xX])\]\s*(.*)$/);
        if (todoMatch) {
          listItems.push({ checked: todoMatch[1].toLowerCase() === 'x', text: todoMatch[2] });
        } else {
          listItems.push({ text: lineText });
        }
        i++;
      }
      elements.push(
        <ul key={`ul-${key++}`} className="my-1.5 space-y-1 pl-4 text-xs">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              {item.checked !== undefined ? (
                <input type="checkbox" readOnly checked={item.checked} className="mt-0.5 h-3.5 w-3.5" />
              ) : (
                <span className="select-none opacity-60">•</span>
              )}
              <span className={item.checked ? 'line-through opacity-60' : ''}>
                {renderInlineMarkdown(item.text, opts)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const listItems: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      elements.push(
        <ol key={`ol-${key++}`} className="my-1.5 list-decimal space-y-1 pl-5 text-xs">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item, opts)}</li>
          ))}
        </ol>
      );
      continue;
    }

    elements.push(
      <p key={`p-${key++}`} className="my-1 text-xs leading-relaxed">
        {renderInlineMarkdown(trimmed, opts)}
      </p>
    );
    i++;
  }

  return elements;
}
