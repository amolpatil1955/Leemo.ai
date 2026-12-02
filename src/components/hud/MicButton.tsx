'use client';

import { useEffect, useRef } from 'react';
import { AudioLines, LoaderCircle, Mic, MicOff, RotateCcw } from 'lucide-react';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { characterSignals } from '@/lib/character/signals';
import { useAppStore, type ConversationState } from '@/store/app-store';

const SKIN: Record<ConversationState, string> = {
  idle: 'from-violet-500 via-indigo-500 to-sky-500',
  connecting: 'from-indigo-500 via-violet-600 to-indigo-700',
  listening: 'from-cyan-400 via-sky-500 to-indigo-500',
  thinking: 'from-violet-500 via-fuchsia-500 to-indigo-500',
  speaking: 'from-pink-500 via-fuchsia-500 to-violet-500',
  disconnected: 'from-slate-500 via-slate-600 to-indigo-700',
};

const RING: Record<ConversationState, string> = {
  idle: 'bg-violet-400/40',
  connecting: 'bg-indigo-400/30',
  listening: 'bg-cyan-300/45',
  thinking: 'bg-fuchsia-400/35',
  speaking: 'bg-pink-400/45',
  disconnected: 'bg-slate-400/25',
};

export function MicButton({ onPress }: { onPress: () => void }) {
  const state = useAppStore((s) => s.conversation);
  const muted = useAppStore((s) => s.micMuted);
  const ref = useRef<HTMLDivElement>(null);

  // Level-reactive glow, updated outside React for 60 fps without re-renders.
  useEffect(() => {
    let raf = 0;
    let level = 0;
    const engine = getAudioEngine();
    const tick = () => {
      const target =
        state === 'speaking' ? Math.min(1, engine.outputLevel() * 5) : state === 'listening' && !muted ? characterSignals.userLevel : 0;
      level += (target - level) * 0.25;
      ref.current?.style.setProperty('--lvl', level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, muted]);

  const active = state !== 'idle' && state !== 'disconnected';
  const label =
    state === 'idle'
      ? 'Start talking to Leemo'
      : state === 'disconnected'
        ? 'Reconnect'
        : state === 'connecting'
          ? 'Connecting'
          : muted
            ? 'Unmute microphone'
            : 'Mute microphone';

  let icon = <Mic className="h-9 w-9" strokeWidth={2.2} />;
  if (state === 'connecting') icon = <LoaderCircle className="h-9 w-9 animate-spin" strokeWidth={2.2} />;
  else if (state === 'disconnected') icon = <RotateCcw className="h-8 w-8" strokeWidth={2.2} />;
  else if (active && muted) icon = <MicOff className="h-9 w-9" strokeWidth={2.2} />;
  else if (state === 'speaking') icon = <AudioLines className="h-9 w-9" strokeWidth={2.2} />;

  return (
    <div ref={ref} className="relative grid h-[92px] w-[92px] place-items-center sm:h-[104px] sm:w-[104px]" style={{ ['--lvl' as string]: 0 }}>
      {/* Ambient rings */}
      {(state === 'idle' || state === 'listening' || state === 'speaking') && !muted && (
        <>
          <span className={`absolute inset-0 rounded-full ${RING[state]} animate-ring`} />
          <span className={`absolute inset-0 rounded-full ${RING[state]} animate-ring [animation-delay:1.2s]`} />
        </>
      )}
      {/* Live level halo */}
      <span
        className={`absolute inset-0 rounded-full ${RING[state]} blur-md transition-opacity`}
        style={{ transform: 'scale(calc(1 + var(--lvl) * 0.55))', opacity: 'calc(0.35 + var(--lvl) * 0.65)' }}
      />
      {state === 'thinking' && (
        <span className="absolute -inset-2 animate-orbit rounded-full">
          <span className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rounded-full bg-fuchsia-300 shadow-[0_0_14px_4px_rgba(240,171,252,0.7)]" />
        </span>
      )}
      <button
        type="button"
        onClick={onPress}
        disabled={state === 'connecting'}
        aria-label={label}
        aria-pressed={active ? !muted : undefined}
        className={`relative grid h-full w-full place-items-center rounded-full bg-gradient-to-br text-white shadow-[0_18px_50px_-10px_rgba(124,58,237,0.75),inset_0_2px_0_rgba(255,255,255,0.35),inset_0_-6px_16px_rgba(30,12,80,0.45)] transition-transform duration-200 hover:scale-[1.04] active:scale-95 disabled:cursor-wait ${
          active && muted ? 'from-slate-500 via-slate-600 to-slate-700' : SKIN[state]
        }`}
        style={{ transform: active && !muted ? 'scale(calc(1 + var(--lvl) * 0.06))' : undefined }}
      >
        <span className="pointer-events-none absolute inset-[6px] rounded-full border border-white/25" />
        {icon}
      </button>
    </div>
  );
}
