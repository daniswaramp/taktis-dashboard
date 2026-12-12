const UNITS: Array<{ unit: Intl.RelativeTimeFormatUnit; ms: number }> = [
  { unit: 'year', ms: 365 * 24 * 60 * 60 * 1000 },
  { unit: 'month', ms: 30 * 24 * 60 * 60 * 1000 },
  { unit: 'week', ms: 7 * 24 * 60 * 60 * 1000 },
  { unit: 'day', ms: 24 * 60 * 60 * 1000 },
  { unit: 'hour', ms: 60 * 60 * 1000 },
  { unit: 'minute', ms: 60 * 1000 },
];

/** "just now", "5 minutes ago", "3 days ago". Future times are treated as "just now". */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const diff = now.getTime() - then;
  if (diff < 60 * 1000) return 'just now';
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const { unit, ms } of UNITS) {
    if (diff >= ms) {
      return formatter.format(-Math.floor(diff / ms), unit);
    }
  }
  return 'just now';
}

/** Compact form for the top bar: "just now", "5m ago", "3h ago", "4d ago", "2w ago", "3mo ago", "1y ago". */
export function formatRelativeTimeShort(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const diff = now.getTime() - then;
  const minute = 60 * 1000;
  if (diff < minute) return 'just now';
  const steps: Array<[string, number]> = [
    ['y', 365 * 24 * 60 * minute],
    ['mo', 30 * 24 * 60 * minute],
    ['w', 7 * 24 * 60 * minute],
    ['d', 24 * 60 * minute],
    ['h', 60 * minute],
    ['m', minute],
  ];
  for (const [suffix, ms] of steps) {
    if (diff >= ms) return `${Math.floor(diff / ms)}${suffix} ago`;
  }
  return 'just now';
}
