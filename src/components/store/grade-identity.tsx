export function GradeLogo({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Grade logo" className={className}>
      <path d="M14 44a22 22 0 1 1 30 8" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" opacity="0.45" />
      <path d="M14 44a22 22 0 0 1 6-24" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      <text x="32" y="42" textAnchor="middle" fontSize="30" fontWeight="800" fill="currentColor" fontFamily="inherit">G</text>
      <circle cx="50" cy="46" r="4" fill="currentColor" />
    </svg>
  );
}

export function GradeAvatar({ size = 64, className }: { size?: 32 | 64 | 128; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" role="img" aria-label="Grade, the ShopGrade Concierge" className={className}>
      <circle cx="64" cy="64" r="62" fill="#1d3b2a" />
      <circle cx="64" cy="64" r="54" fill="#d9f99d" />
      <path d="M30 82a40 40 0 0 1 68 0" fill="none" stroke="#1d3b2a" strokeWidth="7" strokeLinecap="round" opacity="0.35" />
      <circle cx="48" cy="58" r="6" fill="#1d3b2a" />
      <circle cx="80" cy="58" r="6" fill="#1d3b2a" />
      <path d="M48 80q16 14 32 0" fill="none" stroke="#1d3b2a" strokeWidth="7" strokeLinecap="round" />
      <path d="M38 34l26-12 26 12-26 10z" fill="#1d3b2a" />
      <path d="M90 38v16" stroke="#1d3b2a" strokeWidth="6" strokeLinecap="round" />
      <circle cx="90" cy="58" r="5" fill="#b45309" />
    </svg>
  );
}
