/**
 * Taktis logo that follows the theme without a flash.
 *
 * Both variants are rendered and CSS (`dark:` follows `html.dark`, which the
 * inline boot script sets before first paint) shows exactly one of them, so
 * there is no client-side swap and no hydration mismatch. The hidden variant
 * is display:none, so only one `alt="Taktis"` reaches assistive tech.
 */
export function TaktisLogo({
  height = 28,
  variant = 'full',
  className = '',
}: {
  /** Rendered height in px. Width follows the artwork's aspect ratio. */
  height?: number;
  /** `full` = mark + wordmark, `mark` = symbol only (small sizes, collapsed states). */
  variant?: 'full' | 'mark';
  className?: string;
}) {
  const base = variant === 'mark' ? '/taktis-mark' : '/taktis-logo';
  const shared = `w-auto max-w-none shrink-0 select-none ${className}`.trim();
  const style = { height };
  return (
    <>
      <img
        src={`${base}.svg`}
        alt="Taktis"
        draggable={false}
        style={style}
        className={`${shared} dark:hidden`}
      />
      <img
        src={`${base}-dark.svg`}
        alt="Taktis"
        draggable={false}
        style={style}
        className={`${shared} hidden dark:block`}
      />
    </>
  );
}
