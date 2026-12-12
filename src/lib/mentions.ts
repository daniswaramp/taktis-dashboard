import type { RichTextSpan } from './types';

/** Derives human-readable display name from an email (e.g. "rina.sari@taktis.id" -> "Rina Sari"). */
export function formatMentionDisplayName(email: string): string {
  const local = email.split('@')[0]?.trim() ?? '';
  if (!local) return email.trim();
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Extracts all plain-text fields inside a block's content object (including column items). */
export function extractTextFromBlockContent(content: unknown): string {
  if (!content || typeof content !== 'object') return '';
  const obj = content as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof obj.text === 'string' && obj.text) parts.push(obj.text);
  if (typeof obj.title === 'string' && obj.title) parts.push(obj.title);
  if (typeof obj.body === 'string' && obj.body) parts.push(obj.body);
  if (Array.isArray(obj.columns)) {
    for (const col of obj.columns) {
      if (!col || typeof col !== 'object') continue;
      const items = (col as { items?: unknown }).items;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
          parts.push(String((item as { text?: unknown }).text));
        }
      }
    }
  }
  return parts.join('\n');
}

interface MemberMatcher {
  canonical: string;
  aliases: string[];
}

function buildMemberMatchers(memberEmails: readonly string[]): MemberMatcher[] {
  const uniqueEmails = Array.from(
    new Set(memberEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))
  );

  // Count first-name tokens across members so ambiguous short names like "@alex" aren't guessed blindly.
  const firstWordCounts = new Map<string, number>();
  for (const email of uniqueEmails) {
    const local = email.split('@')[0] ?? '';
    const first = local.split(/[._-]+/).filter(Boolean)[0]?.toLowerCase();
    if (first) {
      firstWordCounts.set(first, (firstWordCounts.get(first) ?? 0) + 1);
    }
  }

  return uniqueEmails.map((email) => {
    const local = email.split('@')[0] ?? '';
    const displayName = formatMentionDisplayName(email);
    const first = local.split(/[._-]+/).filter(Boolean)[0]?.toLowerCase();
    const aliases = new Set<string>([email, local, displayName]);
    if (first && first.length >= 2 && firstWordCounts.get(first) === 1) {
      aliases.add(first);
    }
    return {
      canonical: email,
      aliases: Array.from(aliases).sort((a, b) => b.length - a.length),
    };
  });
}

function buildMentionRegex(aliases: readonly string[]): RegExp | null {
  const nonEmpty = aliases.filter(Boolean).sort((a, b) => b.length - a.length);
  if (nonEmpty.length === 0) return null;
  const pattern = nonEmpty.map(escapeRegExp).join('|');
  // Boundary-safe @alias match (start or non-word before @, and non-word/whitespace/punctuation after alias)
  return new RegExp(`(?:^|[^\\w.])@(${pattern})(?=$|[^\\w@])`, 'gi');
}

/**
 * Extracts mentioned workspace member emails from block rich_text spans (mailto: links), markdown
 * mailto links, explicit `@email`, and `@DisplayName` / `@localpart` tokens.
 */
export function extractMentionedEmails(
  input: {
    text?: string;
    content?: unknown;
    richText?: readonly RichTextSpan[] | null;
  },
  memberEmails: readonly string[],
): string[] {
  const membersSet = new Set(memberEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const found = new Set<string>();

  const recordEmail = (raw: string) => {
    const norm = raw.trim().toLowerCase();
    if (!norm) return;
    if (membersSet.size === 0 || membersSet.has(norm)) {
      found.add(norm);
    }
  };

  if (Array.isArray(input.richText)) {
    for (const span of input.richText) {
      if (typeof span?.href === 'string' && span.href.toLowerCase().startsWith('mailto:')) {
        recordEmail(span.href.slice('mailto:'.length).split('?')[0]);
      }
    }
  }

  const combinedText = [input.text ?? '', extractTextFromBlockContent(input.content)]
    .filter(Boolean)
    .join('\n');

  if (!combinedText || !combinedText.includes('@') && !combinedText.toLowerCase().includes('mailto:')) {
    return Array.from(found);
  }

  // Markdown [label](mailto:someone@domain)
  const mailtoMdRe = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;
  let m: RegExpExecArray | null;
  while ((m = mailtoMdRe.exec(combinedText)) !== null) {
    recordEmail(m[1]);
  }

  // Explicit @user@domain.com in text
  const directEmailRe = /(?:^|[^\w.])@([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;
  while ((m = directEmailRe.exec(combinedText)) !== null) {
    recordEmail(m[1]);
  }

  // Match @Display Name / @localpart aliases for known workspace members
  const matchers = buildMemberMatchers(memberEmails);
  const allAliases = matchers.flatMap((mm) => mm.aliases);
  const aliasToEmail = new Map<string, string>();
  for (const mm of matchers) {
    for (const a of mm.aliases) {
      aliasToEmail.set(a.toLowerCase(), mm.canonical);
    }
  }

  const mentionRe = buildMentionRegex(allAliases);
  if (mentionRe) {
    while ((m = mentionRe.exec(combinedText)) !== null) {
      const target = aliasToEmail.get(m[1].toLowerCase());
      if (target) found.add(target);
    }
  }

  return Array.from(found);
}

/** Splits a comment body into plain text and highlighted @mention segments for rendering. */
export function splitCommentMentions(
  body: string,
  memberEmails: readonly string[],
): Array<{ text: string; email: string | null }> {
  if (!body || !body.includes('@')) return [{ text: body, email: null }];
  const matchers = buildMemberMatchers(memberEmails);
  const aliasToEmail = new Map<string, string>();
  const allAliases: string[] = [];
  for (const mm of matchers) {
    for (const a of mm.aliases) {
      aliasToEmail.set(a.toLowerCase(), mm.canonical);
      allAliases.push(a);
    }
  }

  const uniqueAliases = Array.from(new Set(allAliases)).sort((a, b) => b.length - a.length);
  const patternParts = [
    ...uniqueAliases.map(escapeRegExp),
    '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}',
  ];
  const re = new RegExp(`(^|[^\\w.])(@(?:${patternParts.join('|')}))(?=$|[^\\w@])`, 'gi');

  const segments: Array<{ text: string; email: string | null }> = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null) {
    const prefix = match[1] ?? '';
    const token = match[2];
    const tokenStart = match.index + prefix.length;
    if (tokenStart > lastIdx) {
      segments.push({ text: body.slice(lastIdx, tokenStart), email: null });
    }
    const rawAlias = token.slice(1).toLowerCase();
    const resolvedEmail = aliasToEmail.get(rawAlias) ?? (rawAlias.includes('@') ? rawAlias : null);
    segments.push({ text: token, email: resolvedEmail });
    lastIdx = tokenStart + token.length;
  }

  if (lastIdx < body.length) {
    segments.push({ text: body.slice(lastIdx), email: null });
  }
  return segments.length > 0 ? segments : [{ text: body, email: null }];
}
