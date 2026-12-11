'use client';

import { forwardRef, useEffect, useRef, type ReactNode } from 'react';
import { LoaderCircle, MessageSquareText, Mic, MicOff, PhoneOff, RotateCcw, Volume1, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { characterSignals } from '@/lib/character/signals';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';
import { STATE_COLORS } from './state';
import { Waveform } from './Waveform';

function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function VolumeControl() {
  const volume = useAppStore((s) => s.settings.volume);
  const muted = useAppStore((s) => s.settings.muted);
  const update = useAppStore((s) => s.updateSettings);
  const Icon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const percent = Math.round((muted ? 0 : volume) * 100);
  return (
    <div className="flex items-center gap-2">
      <Tip label={muted ? 'Unmute Leemo' : 'Mute Leemo'}>
        <Button variant="ghost" size="icon-lg" onClick={() => update({ muted: !muted })} aria-label={muted ? 'Unmute Leemo' : 'Mute Leemo'}>
          <Icon />
        </Button>
      </Tip>
      <Slider
        value={[percent]}
        max={100}
        step={1}
        onValueChange={([v]) => update({ volume: v / 100, muted: false })}
        className="hidden w-24 sm:flex"
        aria-label="Voice volume"
      />
    </div>
  );
}

function TalkButton() {
  const { primary } = useConversationActions();
  const state = useAppStore((s) => s.conversation);
  const muted = useAppStore((s) => s.micMuted);
  const ring = useRef<HTMLSpanElement>(null);
  const active = state !== 'idle' && state !== 'disconnected';

  // Voice-level halo, animated outside React (no re-renders at 60 fps).
  useEffect(() => {
    let raf = 0;
    let level = 0;
    const engine = getAudioEngine();
    const tick = () => {
      const target = state === 'speaking' ? Math.min(1, engine.outputLevel() * 5) : state === 'listening' && !muted ? characterSignals.userLevel : 0;
      level += (target - level) * 0.22;
      if (ring.current) {
        ring.current.style.transform = `scale(${1 + level * 0.32})`;
        ring.current.style.opacity = String(level > 0.02 ? 0.2 + level * 0.45 : 0);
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

  let icon = <Mic className="size-6" />;
  if (state === 'connecting') icon = <LoaderCircle className="size-6 animate-spin" />;
  else if (state === 'disconnected') icon = <RotateCcw className="size-[22px]" />;
  else if (active && muted) icon = <MicOff className="size-6" />;

  const style = active && muted ? 'bg-secondary text-muted-foreground hover:bg-accent' : active ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'bg-brand text-brand-foreground hover:bg-brand/90';

  return (
    <div className="relative grid size-14 place-items-center">
      <span ref={ring} className="pointer-events-none absolute inset-0 rounded-full transition-colors duration-300" style={{ background: STATE_COLORS[state], opacity: 0 }} />
      <Tip label={label}>
        <button
          type="button"
          onClick={primary}
          disabled={state === 'connecting'}
          aria-label={label}
          aria-pressed={active ? !muted : undefined}
          className={`relative grid size-14 place-items-center rounded-full shadow-lg ring-1 ring-white/10 transition-all duration-200 ease-out hover:scale-[1.04] active:scale-95 disabled:cursor-wait ${style}`}
        >
          {icon}
        </button>
      </Tip>
    </div>
  );
}

export const ControlDock = forwardRef<HTMLDivElement>(function ControlDock(_, ref) {
  const { stop } = useConversationActions();
  const state = useAppStore((s) => s.conversation);
  const setTranscriptOpen = useAppStore((s) => s.setTranscriptOpen);
  const active = state !== 'idle' && state !== 'disconnected';

  return (
    <div ref={ref} className="glass pointer-events-auto mx-auto w-full max-w-2xl rounded-3xl px-3 pb-3 pt-2.5 sm:px-4">
      <Waveform className="mb-2" />
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <VolumeControl />
        <div className="flex items-center gap-3">
          <TalkButton />
          <Tip label="End conversation">
            <Button
              variant="destructive"
              size="icon-lg"
              onClick={stop}
              disabled={!active}
              aria-label="End conversation"
              className="size-11 rounded-full transition-all duration-200"
            >
              <PhoneOff />
            </Button>
          </Tip>
        </div>
        <div className="flex items-center justify-end gap-2">
          {state === 'idle' && (
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
              <Kbd>Space</Kbd> talk <Kbd>Esc</Kbd> end
            </span>
          )}
          <Button variant="ghost" size="icon-lg" className="lg:hidden" onClick={() => setTranscriptOpen(true)} aria-label="Show transcript">
            <MessageSquareText />
          </Button>
        </div>
      </div>
    </div>
  );
});
