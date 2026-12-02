'use client';

import { useEffect, useState } from 'react';
import { useAppStore } from '@/store/app-store';

const VISIBLE_MS = 7_000;

/** Single-line live captions (optional, for accessibility and language checks). */
export function Captions() {
  const caption = useAppStore((s) => s.caption);
  const enabled = useAppStore((s) => s.settings.captions);
  const [expiredAt, setExpiredAt] = useState(0);

  useEffect(() => {
    if (!caption) return;
    const timer = setTimeout(() => setExpiredAt(caption.at), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [caption]);

  const visible = enabled && !!caption && caption.text && expiredAt !== caption.at;
  return (
    <div className="pointer-events-none flex min-h-[3.25rem] items-end justify-center px-6" aria-live="polite">
      {visible && (
        <p
          key={caption.id}
          className={`line-clamp-2 max-w-2xl animate-fade-up text-balance rounded-2xl px-4 py-2 text-center text-[15px] leading-snug shadow-lg backdrop-blur-md transition-opacity sm:text-base ${
            caption.role === 'assistant' ? 'bg-violet-950/45 text-white' : 'bg-sky-950/35 text-sky-100/85 italic'
          }`}
        >
          {caption.role === 'user' && <span className="mr-1.5 not-italic text-sky-300/80">You:</span>}
          {caption.text.length > 220 ? `…${caption.text.slice(-220)}` : caption.text}
        </p>
      )}
    </div>
  );
}
