import type { ActivityLogEntry } from './types';

/** Human wording for an activity log action, for the Inbox and page activity panels. */
export function describeActivity(entry: Pick<ActivityLogEntry, 'action' | 'diff'>, subject = 'this page'): string {
  switch (entry.action) {
    case 'trash_page':
      return `moved ${subject} to Trash`;
    case 'restore_page':
      return `restored ${subject} from Trash`;
    case 'purge_page':
      return `deleted ${subject} permanently`;
    case 'move_page':
      return `moved ${subject}`;
    case 'favorite_page':
      return `added ${subject} to favorites`;
    case 'unfavorite_page':
      return `removed ${subject} from favorites`;
    case 'create_database_item':
      return `added ${subject} to a database`;
    case 'update_properties':
      return `updated the properties of ${subject}`;
    case 'mention_in_comment': {
      const target = typeof entry.diff?.mentioned_email === 'string' ? entry.diff.mentioned_email : 'you';
      return `mentioned ${target} in a comment on ${subject}`;
    }
    case 'mention_in_page': {
      const target = typeof entry.diff?.mentioned_email === 'string' ? entry.diff.mentioned_email : 'you';
      return `mentioned ${target} on ${subject}`;
    }
    default:
      return entry.action.replace(/_/g, ' ');
  }
}

/** "Today 09:12", "Yesterday 18:40" or "4 Dec 2026" for the footer of the page menu. */
export function formatEditedStamp(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, now)) return `Today ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return `Yesterday ${time}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
