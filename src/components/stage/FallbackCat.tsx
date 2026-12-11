'use client';

import { useEffect, useRef } from 'react';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { LipSyncAnalyzer } from '@/lib/audio/lipsync';
import { characterSignals, triggerReaction } from '@/lib/character/signals';

/**
 * 2D Leemo for devices without WebGL. Still lip-synced to the real
 * playback audio and still reacts to taps, just without the 3D room.
 */
export function FallbackCat({ reason }: { reason?: string }) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const engine = getAudioEngine();
    const lipsync = new LipSyncAnalyzer();
    let freq = new Float32Array(512);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const analyser = engine.outputAnalyser;
      let weights = lipsync.weights;
      if (analyser && engine.playing) {
        if (freq.length !== analyser.frequencyBinCount) freq = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(freq);
        weights = lipsync.update(engine.outputLevel(), freq, engine.sampleRate, dt);
      } else {
        weights = lipsync.update(0, null, engine.sampleRate, dt);
      }
      const el = ref.current;
      if (!el) return;
      el.style.setProperty('--open', weights.open.toFixed(3));
      el.style.setProperty('--wide', weights.wide.toFixed(3));
      el.style.setProperty('--ear', characterSignals.userSpeaking ? '1' : '0');
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="absolute inset-0 grid place-items-center pb-16 pt-12">
      <svg
        ref={ref}
        viewBox="0 0 200 220"
        className="h-[min(52dvh,420px)] w-auto animate-breathe cursor-pointer drop-shadow-[0_20px_50px_rgba(0,0,0,0.5)]"
        onClick={() => triggerReaction('pat')}
        role="img"
        aria-label="Leemo (2D)"
        style={{ ['--open' as string]: 0, ['--wide' as string]: 0 }}
      >
        <defs>
          <radialGradient id="fb-fur" cx="50%" cy="35%" r="70%">
            <stop offset="0" stopColor="#6b7180" />
            <stop offset="1" stopColor="#4a4f5b" />
          </radialGradient>
        </defs>
        <ellipse cx="100" cy="185" rx="62" ry="34" fill="url(#fb-fur)" />
        <ellipse cx="100" cy="196" rx="34" ry="22" fill="#d7dbe3" />
        <g style={{ transformOrigin: '60px 60px', transform: 'rotate(calc(var(--ear) * -8deg))', transition: 'transform .3s' }}>
          <path d="M42 78 L48 18 L86 52 Z" fill="#545a66" />
          <path d="M50 66 L53 32 L76 54 Z" fill="#b88c99" />
        </g>
        <g style={{ transformOrigin: '140px 60px', transform: 'rotate(calc(var(--ear) * 8deg))', transition: 'transform .3s' }}>
          <path d="M158 78 L152 18 L114 52 Z" fill="#545a66" />
          <path d="M150 66 L147 32 L124 54 Z" fill="#b88c99" />
        </g>
        <ellipse cx="100" cy="100" rx="70" ry="58" fill="url(#fb-fur)" />
        <ellipse cx="100" cy="126" rx="34" ry="22" fill="#d7dbe3" />
        <g className="fallback-eyes">
          <ellipse cx="74" cy="96" rx="14" ry="17" fill="#fff" />
          <ellipse cx="126" cy="96" rx="14" ry="17" fill="#fff" />
          <circle cx="76" cy="98" r="10" fill="#e2a33a" />
          <circle cx="124" cy="98" r="10" fill="#e2a33a" />
          <circle cx="76" cy="98" r="5.5" fill="#130a21" />
          <circle cx="124" cy="98" r="5.5" fill="#130a21" />
          <circle cx="72" cy="93" r="3" fill="#fff" />
          <circle cx="120" cy="93" r="3" fill="#fff" />
        </g>
        <path d="M94 114 L106 114 L100 121 Z" fill="#a9727f" />
        <ellipse
          cx="100"
          cy="131"
          fill="#5b1331"
          style={{ rx: 'calc(7px + var(--wide) * 8px + var(--open) * 3px)', ry: 'calc(1px + var(--open) * 11px)' } as React.CSSProperties}
        />
        <path d="M100 121 Q100 127 93 128 M100 121 Q100 127 107 128" stroke="#41212f" strokeWidth="2" fill="none" strokeLinecap="round" />
      </svg>
      {reason && <p className="absolute bottom-24 rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-xs text-muted">{reason}</p>}
    </div>
  );
}
