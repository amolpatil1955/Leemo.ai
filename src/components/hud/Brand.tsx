import { BRAND_WORDMARK } from '@/lib/config';

/** Leemo mark: a squircle with two subtle ear notches and a voice glyph. */
export function LogoMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M10 18 L14 6 L24 14 H40 L50 6 L54 18 V46 A12 12 0 0 1 42 58 H22 A12 12 0 0 1 10 46 Z" fill="var(--color-accent)" />
      <g fill="#fff">
        <rect x="20" y="30" width="4" height="12" rx="2" />
        <rect x="30" y="25" width="4" height="22" rx="2" />
        <rect x="40" y="31" width="4" height="10" rx="2" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-semibold tracking-[-0.02em] ${className}`}>
      {BRAND_WORDMARK}
      <span className="text-accent">.</span>
    </span>
  );
}
