'use client';

import { useEffect, useRef } from 'react';
import { LoaderCircle, MessageSquareText, Mic, MicOff, PhoneOff, RotateCcw, Volume1, Volume2, VolumeX } from 'lucide-react';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { characterSignals } from '@/lib/character/signals';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';
import { STATE_COLORS } from './state';
import { Waveform } from './Waveform';

function VolumeControl() {
  const volume = useAppStore((s) => s.settings.volume);
  const muted = useAppStore((s) => s.settings.muted);
  const update = useAppStore((s) => s.updateSettings);
  const Icon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const percent = Math.round((muted ? 0 : volume) * 100);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => update({ muted: !muted })}
        className="btn-icon h-10 w-10"
        aria-label={muted ? 'Unmute Leemo' : 'Mute Leemo'}
        title={muted ? 'Unmute Leemo' : 'Mute Leemo'}
      >
        <Icon className="h-[18px] w-[18px]" />
      </button>
      <input
        type="range"
        min={0}
        max={100}
        value={percent}
        onChange={(e) => update({ volume: Number(e.target.value) / 100, muted: false })}
        className="range hidden w-24 sm:block"
        style={{ ['--fill' as string]: `${percent}%` }}
        aria-label="Voice volume"
      />
    </div>
  );
}

function PrimaryButton() {
  const { primary } = useConversationActions();
  const state = useAppStore((s) => s.conversation);
  const muted = useAppStore((s) => s.micMuted);
  const ring = useRef<HTMLSpanElement>(null);
  const active = state !== 'idle' && state !== 'disconnected';

  // Level ring driven outside React (no re-renders at 60 fps).
  useEffect(() => {
    let raf = 0;
    let level = 0;
    const engine = getAudioEngine();
    const tick = () => {
      const target = state === 'speaking' ? Math.min(1, engine.outputLevel() * 5) : state === 'listening' && !muted ? characterSignals.userLevel : 0;
      level += (target - level) * 0.25;
      if (ring.current) {
        ring.current.style.transform = `scale(${1 + level * 0.28})`;
        ring.current.style.opacity = String(level > 0.02 ? 0.25 + level * 0.5 : 0);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, muted]);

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

  let icon = <Mic className="h-6 w-6" />;
  if (state === 'connecting') icon = <LoaderCircle className="h-6 w-6 animate-spin" />;
  else if (state === 'disconnected') icon = <RotateCcw className="h-[22px] w-[22px]" />;
  else if (active && muted) icon = <MicOff className="h-6 w-6" />;

  const muteStyle = active && muted;
  return (
    <div className="relative grid h-16 w-16 place-items-center">
      <span
        ref={ring}
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{ background: STATE_COLORS[state], opacity: 0, transition: 'background-color .3s' }}
      />
      <button
        type="button"
        onClick={primary}
        disabled={state === 'connecting'}
        aria-label={label}
        title={label}
        aria-pressed={active ? !muted : undefined}
        className={`relative grid h-16 w-16 place-items-center rounded-full shadow-lg transition duration-150 active:scale-95 disabled:cursor-wait ${
          muteStyle
            ? 'border border-line-strong bg-elevated text-muted hover:text-fg'
            : active
              ? 'bg-fg text-bg hover:bg-white'
              : 'bg-accent text-white shadow-accent/30 hover:bg-accent-strong'
        }`}
      >
        {icon}
      </button>
    </div>
  );
}

export function ControlBar() {
  const { stop } = useConversationActions();
  const state = useAppStore((s) => s.conversation);
  const setTranscriptOpen = useAppStore((s) => s.setTranscriptOpen);
  const active = state !== 'idle' && state !== 'disconnected';
  const hint = state === 'idle';

  return (
    <div className="shrink-0 border-t border-line bg-panel px-3 pb-[calc(var(--safe-bottom)+12px)] pt-3 sm:px-5">
      <Waveform className="mb-3" />
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div className="flex items-center">
          <VolumeControl />
        </div>
        <div className="flex items-center gap-3">
          <PrimaryButton />
          <button
            type="button"
            onClick={stop}
            disabled={!active}
            aria-label="End conversation"
            title="End conversation"
            className="grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-panel-2 text-bad transition hover:border-bad/50 hover:bg-bad/10 active:scale-95 disabled:pointer-events-none disabled:text-subtle disabled:opacity-50"
          >
            <PhoneOff className="h-[18px] w-[18px]" />
          </button>
        </div>
        <div className="flex items-center justify-end gap-3">
          {hint && (
            <span className="hidden items-center gap-1.5 text-xs text-subtle md:flex">
              <span className="kbd">Space</span> talk · <span className="kbd">Esc</span> end
            </span>
          )}
          <button type="button" onClick={() => setTranscriptOpen(true)} className="btn-icon h-10 w-10 lg:hidden" aria-label="Show transcript">
            <MessageSquareText className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
}
