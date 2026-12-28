/** The KASHTA mark: a low dune with one light above it. The light takes the mode's colour (--accent). */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M.5 21.5c2.6-4 5.7-6.6 9.2-6.6 4.6 0 8.7 2.6 13.8 6.8V23H.5z" fill="currentColor" />
      <circle className="brand-dot" cx="17.6" cy="7.6" r="2.7" fill="var(--accent, #ef9152)" />
    </svg>
  );
}
