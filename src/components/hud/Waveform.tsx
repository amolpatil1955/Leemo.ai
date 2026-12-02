'use client';

import { useEffect, useRef } from 'react';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { useAppStore, type ConversationState } from '@/store/app-store';

const COLORS: Record<ConversationState, [string, string]> = {
  idle: ['#a78bfa', '#60a5fa'],
  connecting: ['#818cf8', '#a78bfa'],
  listening: ['#22d3ee', '#60a5fa'],
  thinking: ['#c084fc', '#818cf8'],
  speaking: ['#f472b6', '#a78bfa'],
  disconnected: ['#94a3b8', '#64748b'],
};

/**
 * Real-time waveform: the microphone while listening, Leemo's actual
 * playback while speaking. Drawn on a canvas in rAF (no React re-renders).
 */
export function Waveform() {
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

    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const analyser = state === 'speaking' ? engine.outputAnalyser : state === 'listening' && !muted ? engine.micAnalyser : null;
      const points = 96;
      const values = new Float32Array(points);
      let peak = 0;
      if (analyser) {
        if (data.length !== analyser.fftSize) data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        const step = data.length / points;
        for (let i = 0; i < points; i++) {
          const v = (data[Math.floor(i * step)] - 128) / 128;
          values[i] = v;
          peak = Math.max(peak, Math.abs(v));
        }
        amp += (Math.min(1, peak * 2.2) - amp) * 0.3;
      } else {
        amp += (0 - amp) * 0.15;
      }

      const [c1, c2] = COLORS[state];
      const gradient = ctx.createLinearGradient(0, 0, w, 0);
      gradient.addColorStop(0, 'rgba(255,255,255,0)');
      gradient.addColorStop(0.18, c1);
      gradient.addColorStop(0.82, c2);
      gradient.addColorStop(1, 'rgba(255,255,255,0)');

      const mid = h / 2;
      // Keep the waveform's shape but scale its height by the smoothed level.
      const gain = ((h / 2) * 0.9 * amp) / Math.max(peak, 0.02);
      const path = () => {
        ctx.beginPath();
        for (let i = 0; i < points; i++) {
          const x = (i / (points - 1)) * w;
          // Taper the ends so the line floats in from the edges.
          const taper = Math.sin((i / (points - 1)) * Math.PI);
          const y = mid + (analyser ? values[i] * gain : 0) * taper;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      };
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = Math.max(4, h * 0.14);
      ctx.strokeStyle = gradient;
      path();
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = Math.max(1.5, h * 0.045);
      path();
      ctx.stroke();
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [state, muted]);

  return <canvas ref={canvasRef} className="h-12 w-full max-w-[520px] sm:h-14" aria-hidden="true" />;
}
