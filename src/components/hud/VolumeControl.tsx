'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useAppStore } from '@/store/app-store';

export function VolumeControl() {
  const volume = useAppStore((s) => s.settings.volume);
  const muted = useAppStore((s) => s.settings.muted);
  const update = useAppStore((s) => s.updateSettings);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const Icon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const percent = Math.round((muted ? 0 : volume) * 100);

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div className="glass absolute bottom-[calc(100%+12px)] left-1/2 flex w-56 -translate-x-1/2 animate-fade-up items-center gap-3 rounded-2xl px-4 py-3">
          <button
            type="button"
            onClick={() => update({ muted: !muted })}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            aria-label={muted ? 'Unmute Leemo' : 'Mute Leemo'}
          >
            <Icon className="h-4 w-4" />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={percent}
            onChange={(e) => update({ volume: Number(e.target.value) / 100, muted: false })}
            className="leemo-range w-full"
            style={{ ['--fill' as string]: `${percent}%` }}
            aria-label="Leemo's voice volume"
          />
          <span className="w-8 text-right text-xs tabular-nums text-white/70">{percent}</span>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="glass grid h-14 w-14 place-items-center rounded-full text-white/90 transition hover:text-white active:scale-95"
        aria-label={`Volume ${percent}%`}
        aria-expanded={open}
      >
        <Icon className="h-6 w-6" />
      </button>
    </div>
  );
}
