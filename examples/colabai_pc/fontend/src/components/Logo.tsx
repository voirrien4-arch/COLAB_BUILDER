export function ColabLogo({ size = 28, withRing = false }: { size?: number; withRing?: boolean }) {
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {withRing && (
        <div className="logo-ring absolute -inset-[3px] rounded-full" style={{ mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), black calc(100% - 2px))', WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), black calc(100% - 2px))' }} />
      )}
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <rect x="2" y="2" width="28" height="28" rx="8" fill="hsl(var(--primary))" />
        <path d="M10 21.5V10.5h3.2v8h6.4v3H10z" fill="white" opacity="0.95" />
        <circle cx="22.5" cy="12" r="2.2" fill="white" />
      </svg>
    </div>
  );
}
