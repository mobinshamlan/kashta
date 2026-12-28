/** A thin Sadu-inspired band: stepped (woven) triangles in muted wool tones on the night ground. */
export function SaduBand({ className = "" }: { className?: string }) {
  return (
    <svg className={`sadu-band ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <pattern id="sadu-unit" width="28" height="14" patternUnits="userSpaceOnUse">
          <rect width="28" height="14" fill="#1b1722" />
          <rect y="0" width="28" height="2" fill="#4d4552" />
          <rect y="12" width="28" height="2" fill="#4d4552" />
          {/* Stepped triangle, built from 2px rows like a weave. */}
          <path d="M2 10h12v-2h-2v-2h-2v-2h-4v2h-2v2h-2z" fill="#a9603d" />
          <path d="M16 10h10v-2h-2v-2h-2v-2h-2v2h-2v2h-2z" fill="#a9603d" opacity="0.85" />
          <rect x="7" y="6" width="2" height="2" fill="#c4bcae" />
          <rect x="20" y="6" width="2" height="2" fill="#c4bcae" />
        </pattern>
      </defs>
      <rect width="100%" height="14" fill="url(#sadu-unit)" />
    </svg>
  );
}
