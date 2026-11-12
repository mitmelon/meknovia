/** MEKNOVIA mark: a gear tooth ring around a chip die. Pure SVG, no assets. */
export function LogoMark({ size = 22 }: { size?: number }) {
  const teeth = Array.from({ length: 8 }, (_, i) => i * 45);
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <g fill="var(--color-accent-primary)">
        {teeth.map((deg) => (
          <rect key={deg} x="14" y="1.5" width="4" height="5" rx="1" transform={`rotate(${deg} 16 16)`} />
        ))}
      </g>
      <circle cx="16" cy="16" r="10" fill="none" stroke="var(--color-accent-primary)" strokeWidth="2.5" />
      <rect x="11" y="11" width="10" height="10" rx="1.5" fill="var(--color-accent-secondary)" />
      <rect x="14" y="14" width="4" height="4" rx=".5" fill="var(--color-bg-main)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className="font-mono text-[13px] font-bold tracking-[.18em] text-text-primary">MEKNOVIA</span>
    </span>
  );
}
