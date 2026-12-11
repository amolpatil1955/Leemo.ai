'use client';

import { useEffect, useRef } from 'react';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { useAppStore } from '@/store/app-store';
import { STATE_COLORS } from './state';

/**
 * Real-time waveform: your microphone while listening, Leemo's actual
 * playback while speaking. Canvas + rAF, no React re-renders.
 */
export function Waveform({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useAppStore((s) => s.conversation);
  const muted = useAppStore((s) => s.micMuted);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const engine = getAudioEngine();
    let raf = 0;
    let data = new Uint8Array(1024);
    let amp = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const color = STATE_COLORS[state];
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const analyser = state === 'speaking' ? engine.outputAnalyser : state === 'listening' && !muted ? engine.micAnalyser : null;
      const bars = Math.max(24, Math.min(72, Math.floor(w / (6 * (window.devicePixelRatio || 1)))));
      const values = new Float32Array(bars);
      let peak = 0;
      if (analyser) {
        if (data.length !== analyser.frequencyBinCount) data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        // Voice band only (~80 Hz – 5 kHz), mirrored so the waveform is symmetric.
        const usable = Math.floor(data.length * 0.22);
        const half = Math.ceil(bars / 2);
        for (let i = 0; i < half; i++) {
          const v = data[Math.floor((i / half) * usable)] / 255;
          values[half - 1 - i] = v;
          values[bars - half + i] = v;
          peak = Math.max(peak, v);
        }
      }
      amp += ((analyser ? Math.min(1, peak * 1.4) : 0) - amp) * 0.25;

      const gap = Math.max(2, Math.round(w / bars / 3));
      const barW = (w - gap * (bars - 1)) / bars;
      const mid = h / 2;
      ctx.fillStyle = color;
      for (let i = 0; i < bars; i++) {
        const v = analyser ? values[i] * (0.35 + 0.65 * amp) : 0;
        const bh = Math.max(barW, v * h * 0.95);
        const x = i * (barW + gap);
        ctx.globalAlpha = analyser ? 0.35 + 0.65 * v : 0.22;
        ctx.beginPath();
        ctx.roundRect(x, mid - bh / 2, barW, bh, barW / 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [state, muted]);

  return <canvas ref={canvasRef} className={`h-9 w-full ${className}`} aria-hidden="true" />;
}
