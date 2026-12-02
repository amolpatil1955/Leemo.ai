import { BRAND_WORDMARK } from '@/lib/config';

/** Leemo logo: a cat-eared speech bubble with a voice waveform, plus the "leemo." wordmark. */
export function LogoGlyph({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="leemo-logo" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f472b6" />
          <stop offset="0.5" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <path
        d="M12 22 L9 6 L24 15 Q32 12.5 40 15 L55 6 L52 22 Q58 30 56 40 Q52 56 32 57 Q12 56 8 40 Q6 30 12 22 Z"
        fill="url(#leemo-logo)"
      />
      <g fill="#fff">
        <rect x="18.5" y="31" width="4.5" height="10" rx="2.25" />
        <rect x="26" y="26" width="4.5" height="20" rx="2.25" />
        <rect x="33.5" y="29" width="4.5" height="14" rx="2.25" />
        <rect x="41" y="32.5" width="4.5" height="7" rx="2.25" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-display font-extrabold tracking-tight ${className}`}>
      {BRAND_WORDMARK}
      <span className="text-brand">.</span>
    </span>
  );
}
