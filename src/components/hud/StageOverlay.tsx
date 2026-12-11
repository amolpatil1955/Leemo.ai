'use client';

import { useEffect, useState } from 'react';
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
    <span className={`font-mono text-xs tabular-nums ${left < 60_000 ? 'text-warn' : 'text-subtle'}`} title="Session time / limit">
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
  const live = state === 'listening' || state === 'thinking' || state === 'speaking' || state === 'connecting';
  return (
    <div
      data-testid="state-badge"
      role="status"
      aria-live="polite"
      className="flex h-8 items-center gap-2 rounded-full border border-line bg-panel/85 px-3 text-[13px] font-medium text-fg backdrop-blur"
    >
      <span className={`h-2 w-2 rounded-full ${live && !muted ? 'animate-pulse-soft' : ''}`} style={{ background: muted && state === 'listening' ? '#6d6d78' : STATE_COLORS[state] }} />
      {label}
    </div>
  );
}

/** Latest line of the conversation on the stage (small screens, where the side panel is hidden). */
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
    <p className="mx-auto line-clamp-3 max-w-xl animate-fade-in rounded-xl border border-line bg-bg/80 px-4 py-2.5 text-center text-sm leading-relaxed text-fg backdrop-blur lg:hidden">
      {caption.role === 'user' && <span className="mr-1.5 text-muted">You:</span>}
      {caption.text}
    </p>
  );
}

export function StageOverlay() {
  const state = useAppStore((s) => s.conversation);
  const provider = useAppStore((s) => s.settings.provider);
  const providers = useAppStore((s) => s.providers);
  const noKeys = providers && !providers.gemini.available && !providers.groq.available;

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <StatePill />
        <SessionClock />
      </div>

      <div className="space-y-3">
        {state === 'idle' && (
          <div className="animate-fade-in text-center">
            <p className="text-lg font-semibold tracking-tight text-fg sm:text-xl">{TAGLINE}</p>
            <p className="mt-1 text-sm text-muted">Press the mic and start talking. English, हिन्दी and Hinglish.</p>
          </div>
        )}
        {provider === 'demo' && (
          <p className="mx-auto w-fit rounded-lg border border-warn/25 bg-warn/10 px-3 py-1.5 text-center text-xs text-warn">
            {noKeys ? 'Demo mode: no AI keys are configured on the server. ' : 'Demo mode: '}Leemo repeats what you say. No AI is used.
          </p>
        )}
        <Subtitle />
      </div>
    </div>
  );
}
