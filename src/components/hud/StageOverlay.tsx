'use client';

import { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { TAGLINE } from '@/lib/config';
import { useAppStore } from '@/store/app-store';
import { STATE_COLORS, STATE_LABELS } from './state';

function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function SessionClock() {
  const startedAt = useAppStore((s) => s.sessionStartedAt);
  const endsAt = useAppStore((s) => s.sessionEndsAt);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!startedAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  if (!startedAt || !endsAt || !now) return null;
  const left = endsAt - now;
  return (
    <span
      className={`glass animate-rise rounded-full px-3 py-1.5 font-mono text-xs tabular-nums ${left < 60_000 ? 'text-warn' : 'text-muted-foreground'}`}
      title="Session time / limit"
    >
      {formatClock(now - startedAt)} / {formatClock(endsAt - startedAt)}
    </span>
  );
}

function StatePill() {
  const state = useAppStore((s) => s.conversation);
  const connection = useAppStore((s) => s.connection);
  const muted = useAppStore((s) => s.micMuted);
  const label =
    state === 'connecting' && connection === 'reconnecting'
      ? 'Reconnecting…'
      : state === 'listening' && muted
        ? 'Mic muted'
        : state === 'speaking'
          ? 'Leemo is speaking'
          : STATE_LABELS[state];
  const live = state !== 'idle' && state !== 'disconnected' && !(muted && state === 'listening');
  const color = muted && state === 'listening' ? '#71717a' : STATE_COLORS[state];
  return (
    <div data-testid="state-badge" role="status" aria-live="polite" className="glass flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium">
      <span className="relative flex size-2">
        {live && <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{ background: color }} />}
        <span className="relative inline-flex size-2 rounded-full transition-colors duration-300" style={{ background: color }} />
      </span>
      <span key={label} className="animate-rise">
        {label}
      </span>
    </div>
  );
}

/** Latest line of the conversation (small screens, where the side panel is hidden). */
function Subtitle() {
  const caption = useAppStore((s) => s.caption);
  const enabled = useAppStore((s) => s.settings.captions);
  const [hiddenAt, setHiddenAt] = useState(0);
  useEffect(() => {
    if (!caption) return;
    const t = setTimeout(() => setHiddenAt(caption.at), 6000);
    return () => clearTimeout(t);
  }, [caption]);
  if (!enabled || !caption?.text || hiddenAt === caption.at) return null;
  return (
    <p key={caption.id} className="glass mx-auto line-clamp-3 max-w-xl animate-rise rounded-2xl px-4 py-2.5 text-center text-sm leading-relaxed lg:hidden">
      {caption.role === 'user' && <span className="mr-1.5 text-muted-foreground">You:</span>}
      {caption.text}
    </p>
  );
}

/** Overlays inside the free stage area: state, session clock, idle hero, demo notice, subtitles. */
export function StageOverlay() {
  const state = useAppStore((s) => s.conversation);
  const provider = useAppStore((s) => s.settings.provider);
  const providers = useAppStore((s) => s.providers);
  const noKeys = providers && !providers.gemini.available && !providers.groq.available;

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <StatePill />
        <SessionClock />
      </div>

      <div className="space-y-2.5">
        {state === 'idle' && (
          <div className="animate-rise text-center [text-shadow:0_2px_18px_rgba(0,0,0,0.6)]">
            <p className="text-xl font-semibold tracking-tight sm:text-2xl">{TAGLINE}</p>
            <p className="mt-1 text-sm text-muted-foreground">Press the mic and start talking · English, हिन्दी, Hinglish</p>
          </div>
        )}
        {provider === 'demo' && (
          <p className="glass mx-auto flex w-fit items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-warn">
            <FlaskConical className="size-3.5" />
            {noKeys ? 'Demo mode: no AI keys are configured on the server. ' : 'Demo mode: '}Leemo repeats what you say. No AI is used.
          </p>
        )}
        <Subtitle />
      </div>
    </div>
  );
}
