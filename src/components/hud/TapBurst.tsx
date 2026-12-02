'use client';

import { useEffect, useState } from 'react';

export interface BurstDetail {
  x: number;
  y: number;
  kind: 'heart' | 'star';
}

export const BURST_EVENT = 'leemo:burst';

export function emitBurst(detail: BurstDetail): void {
  window.dispatchEvent(new CustomEvent<BurstDetail>(BURST_EVENT, { detail }));
}

interface Particle extends BurstDetail {
  id: number;
  dx: number;
  delay: number;
  size: number;
}

let nextId = 1;

/** Little hearts / sparkles that float up where Leemo was tapped. */
export function TapBurst() {
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    const onBurst = (event: Event) => {
      const detail = (event as CustomEvent<BurstDetail>).detail;
      const batch: Particle[] = Array.from({ length: 5 }, (_, i) => ({
        ...detail,
        id: nextId++,
        dx: (i - 2) * 22 + (Math.random() - 0.5) * 16,
        delay: i * 60,
        size: 14 + Math.random() * 12,
      }));
      setParticles((p) => [...p.slice(-20), ...batch]);
      const ids = new Set(batch.map((b) => b.id));
      setTimeout(() => setParticles((p) => p.filter((x) => !ids.has(x.id))), 1700);
    };
    window.addEventListener(BURST_EVENT, onBurst);
    return () => window.removeEventListener(BURST_EVENT, onBurst);
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden" aria-hidden="true">
      {particles.map((p) => (
        <svg
          key={p.id}
          viewBox="0 0 24 24"
          className="absolute animate-float-up opacity-0 drop-shadow-[0_0_8px_rgba(244,114,182,0.8)]"
          style={{ left: p.x, top: p.y, width: p.size, height: p.size, animationDelay: `${p.delay}ms`, ['--dx' as string]: `${p.dx}px` }}
        >
          {p.kind === 'heart' ? (
            <path fill="#f9a8d4" d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.5 1.1 4.3 2.4.8-1.3 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" />
          ) : (
            <path fill="#a5f3fc" d="M12 2l2.4 6.9L21.5 9l-5.6 4.4 2 7.1L12 16.6 6.1 20.5l2-7.1L2.5 9l7.1-.1z" />
          )}
        </svg>
      ))}
    </div>
  );
}
