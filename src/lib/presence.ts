export type PresenceView = 'home' | 'tasks' | 'page';

export interface PresencePayload {
  email: string;
  activeView: PresenceView;
  pageId: string | null;
  pageTitle: string | null;
  onlineAt: string;
}

export interface MemberPresence {
  email: string;
  name: string;
  initials: string;
  online: boolean;
  isCurrentUser: boolean;
  activeView: PresenceView | null;
  pageId: string | null;
  pageTitle: string | null;
  onlineAt: string | null;
}

/** Derives a clean display name from an email address (e.g. "rina.sari@taktis.id" -> "Rina Sari"). */
export function formatMemberName(email: string): string {
  const local = email.split('@')[0]?.trim() || email.trim();
  const parts = local.split(/[._+\-]+/).filter(Boolean);
  if (parts.length === 0) return email.trim() || 'User';
  return parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Returns 1-2 uppercase avatar initials derived from an email address. */
export function getMemberInitials(email: string): string {
  const local = email.split('@')[0]?.trim() || email.trim();
  const parts = local.split(/[._+\-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  const clean = (parts[0] || local).replace(/[^a-zA-Z0-9]/g, '');
  if (clean.length >= 2) return clean.slice(0, 2).toUpperCase();
  return (clean.charAt(0) || '?').toUpperCase();
}

function asView(value: unknown): PresenceView | null {
  return value === 'home' || value === 'tasks' || value === 'page' ? value : null;
}

/**
 * Merges the workspace's registered accounts (`allowed_emails`) with Supabase Realtime Presence state
 * so every registered member appears with live `online`/`offline` status and current view info.
 */
export function buildMemberPresenceList(
  registeredEmails: readonly string[],
  presenceState: Record<string, readonly Record<string, unknown>[]>,
  currentUserEmail: string,
  selfTracked = false,
): MemberPresence[] {
  const byNorm = new Map<string, { email: string; metas: Record<string, unknown>[] }>();

  const ensureUser = (rawEmail: string) => {
    const trimmed = rawEmail.trim();
    if (!trimmed) return null;
    const norm = trimmed.toLowerCase();
    let entry = byNorm.get(norm);
    if (!entry) {
      entry = { email: trimmed, metas: [] };
      byNorm.set(norm, entry);
    }
    return entry;
  };

  for (const email of registeredEmails) {
    ensureUser(email);
  }
  if (currentUserEmail) {
    ensureUser(currentUserEmail);
  }

  for (const [key, rawMetas] of Object.entries(presenceState)) {
    const metas = Array.isArray(rawMetas) ? rawMetas : [];
    for (const meta of metas) {
      if (!meta || typeof meta !== 'object') continue;
      const metaEmail = typeof meta.email === 'string' && meta.email.trim() ? meta.email.trim() : key.trim();
      const target = ensureUser(metaEmail);
      if (target) {
        target.metas.push(meta);
      }
    }
  }

  const currentNorm = currentUserEmail.trim().toLowerCase();
  const list: MemberPresence[] = [];

  for (const [norm, { email, metas }] of byNorm.entries()) {
    const isCurrentUser = Boolean(currentNorm) && norm === currentNorm;
    const online = metas.length > 0 || (selfTracked && isCurrentUser);

    let latestMeta: Record<string, unknown> | null = null;
    if (metas.length > 0) {
      latestMeta = metas.reduce((best, cur) => {
        const bestAt = typeof best.onlineAt === 'string' ? best.onlineAt : '';
        const curAt = typeof cur.onlineAt === 'string' ? cur.onlineAt : '';
        return curAt >= bestAt ? cur : best;
      }, metas[0]);
    }

    const activeView = latestMeta ? asView(latestMeta.activeView) : null;
    const pageId =
      activeView === 'page' && latestMeta && typeof latestMeta.pageId === 'string' && latestMeta.pageId
        ? latestMeta.pageId
        : null;
    const pageTitle =
      activeView === 'page' && latestMeta && typeof latestMeta.pageTitle === 'string' && latestMeta.pageTitle
        ? latestMeta.pageTitle
        : null;
    const onlineAt =
      latestMeta && typeof latestMeta.onlineAt === 'string' && latestMeta.onlineAt ? latestMeta.onlineAt : null;

    list.push({
      email,
      name: formatMemberName(email),
      initials: getMemberInitials(email),
      online,
      isCurrentUser,
      activeView,
      pageId,
      pageTitle,
      onlineAt,
    });
  }

  list.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    if (a.online && a.isCurrentUser !== b.isCurrentUser) return a.isCurrentUser ? -1 : 1;
    return a.email.localeCompare(b.email);
  });

  return list;
}
