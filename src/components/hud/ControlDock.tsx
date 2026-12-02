'use client';

import { PhoneOff } from 'lucide-react';
import { TAGLINE } from '@/lib/config';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';
import { MicButton } from './MicButton';
import { VolumeControl } from './VolumeControl';
import { Waveform } from './Waveform';

function StateBadge() {
  const state = useAppStore((s) => s.conversation);
  const connection = useAppStore((s) => s.connection);
  const muted = useAppStore((s) => s.micMuted);

  if (state === 'idle') {
    return (
      <div className="animate-fade-up text-center" data-testid="state-badge">
        <p className="font-display text-xl font-bold text-white md:hidden">
          <span className="text-brand">{TAGLINE}</span>
        </p>
        <p className="mt-1 text-sm text-haze/75 md:text-base">Tap the mic and just start talking</p>
      </div>
    );
  }

  const text =
    state === 'connecting'
      ? connection === 'reconnecting'
        ? 'Reconnecting…'
        : 'Connecting…'
      : state === 'listening'
        ? muted
          ? 'Mic muted — tap to unmute'
          : 'Listening…'
        : state === 'thinking'
          ? 'Thinking…'
          : state === 'speaking'
            ? 'Leemo is speaking — talk anytime to interrupt'
            : 'Disconnected — tap to reconnect';

  const dot =
    state === 'listening'
      ? 'bg-cyan-300'
      : state === 'thinking'
        ? 'bg-fuchsia-300'
        : state === 'speaking'
          ? 'bg-pink-300'
          : state === 'disconnected'
            ? 'bg-rose-400'
            : 'bg-amber-300';

  return (
    <div className="glass flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold" role="status" aria-live="polite" data-testid="state-badge">
      <span className={`h-2 w-2 rounded-full ${dot} ${state === 'disconnected' || muted ? '' : 'animate-pulse'}`} />
      <span className={state === 'thinking' || state === 'connecting' ? 'shimmer-text' : 'text-white/90'}>{text}</span>
    </div>
  );
}

export function ControlDock() {
  const { primary, stop } = useConversationActions();
  const state = useAppStore((s) => s.conversation);
  const active = state !== 'idle' && state !== 'disconnected';

  return (
    <div className="pointer-events-auto relative z-20 flex flex-col items-center gap-2 px-4 pb-[calc(var(--safe-bottom)+18px)] sm:gap-3 sm:pb-[calc(var(--safe-bottom)+26px)]">
      <StateBadge />
      <Waveform />
      <div className="flex items-center gap-7 sm:gap-10">
        <VolumeControl />
        <MicButton onPress={primary} />
        <button
          type="button"
          onClick={stop}
          disabled={!active}
          aria-label="End conversation"
          className={`grid h-14 w-14 place-items-center rounded-full text-white shadow-[0_12px_30px_-8px_rgba(244,63,94,0.7)] transition active:scale-95 ${
            active ? 'bg-gradient-to-br from-rose-500 to-red-600 hover:brightness-110' : 'glass pointer-events-none opacity-35 shadow-none'
          }`}
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
