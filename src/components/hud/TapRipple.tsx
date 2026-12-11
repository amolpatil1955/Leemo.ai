'use client';

import { useEffect, useState } from 'react';

export const TAP_EVENT = 'leemo:tap';

export function emitTap(x: number, y: number): void {
  window.dispatchEvent(new CustomEvent(TAP_EVENT, { detail: { x, y } }));
}

let nextId = 1;

/** A subtle ring where Leemo was tapped (feedback for the 3D reaction). */
export function TapRipple() {
  const [ripples, setRipples] = useState<Array<{ id: number; x: number; y: number }>>([]);

  useEffect(() => {
    const onTap = (event: Event) => {
      const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail;
      const id = nextId++;
      setRipples((r) => [...r.slice(-4), { id, x, y }]);
      setTimeout(() => setRipples((r) => r.filter((p) => p.id !== id)), 650);
    };
    window.addEventListener(TAP_EVENT, onTap);
    return () => window.removeEventListener(TAP_EVENT, onTap);
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-10" aria-hidden="true">
      {ripples.map((r) => (
        <span
          key={r.id}
          data-testid="tap-ripple"
          className="absolute h-14 w-14 animate-ripple rounded-full border-2 border-accent"
          style={{ left: r.x, top: r.y }}
        />
      ))}
    </div>
  );
}
