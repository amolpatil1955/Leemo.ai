'use client';

import { Settings2, Wifi, WifiOff } from 'lucide-react';
import { APP_NAME, PROVIDER_LABELS, TAGLINE } from '@/lib/config';
import { useAppStore } from '@/store/app-store';
import { LogoGlyph, Wordmark } from './BrandMark';

function StatusPill() {
  const online = useAppStore((s) => s.online);
  const connection = useAppStore((s) => s.connection);
  const attempt = useAppStore((s) => s.reconnectAttempt);

  let label = 'Online';
  let dot = 'bg-emerald-400';
  let pulse = false;
  if (!online) {
    label = 'Offline';
    dot = 'bg-rose-500';
  } else if (connection === 'connected') {
    label = 'Live';
    pulse = true;
  } else if (connection === 'connecting') {
    label = 'Connecting';
    dot = 'bg-amber-300';
    pulse = true;
  } else if (connection === 'reconnecting') {
    label = attempt > 1 ? `Reconnecting · ${attempt}` : 'Reconnecting';
    dot = 'bg-amber-300';
    pulse = true;
  } else if (connection === 'error') {
    label = 'Disconnected';
    dot = 'bg-rose-400';
  }

  return (
    <div className="glass flex h-9 items-center gap-2 rounded-full px-3 text-xs font-semibold text-white/90" role="status" aria-live="polite">
      <span className="relative flex h-2.5 w-2.5">
        {pulse && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dot}`} />}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${dot}`} />
      </span>
      {online ? <Wifi className="hidden h-3.5 w-3.5 text-white/60 sm:block" aria-hidden /> : <WifiOff className="h-3.5 w-3.5 text-rose-300" aria-hidden />}
      <span>{label}</span>
    </div>
  );
}

export function ModeChip({ className = '' }: { className?: string }) {
  const provider = useAppStore((s) => s.settings.provider);
  const providers = useAppStore((s) => s.providers);
  const providersError = useAppStore((s) => s.providersError);
  const hydrated = useAppStore((s) => s.hydrated);
  // Never show a mode we have not confirmed with the server.
  if (!hydrated || (!providers && !providersError)) return null;
  if (!providers) {
    return (
      <div className={`flex h-8 items-center gap-2 rounded-full border border-rose-400/30 bg-rose-500/10 px-3 text-[11px] font-semibold text-rose-100 ${className}`}>
        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
        Server unreachable · demo only
      </div>
    );
  }

  const noKeys = providers && !providers.gemini.available && !providers.groq.available;
  const unavailable = provider !== 'demo' && providers && !providers[provider].available;
  let text: string;
  let tone: string;
  if (provider === 'demo') {
    text = noKeys ? 'Demo mode · no AI keys configured' : 'Demo mode · Echo, no AI';
    tone = 'border-amber-300/30 bg-amber-300/10 text-amber-100';
  } else if (unavailable) {
    text = `${PROVIDER_LABELS[provider].name} not configured`;
    tone = 'border-rose-400/30 bg-rose-500/10 text-rose-100';
  } else {
    text = `Real AI · ${PROVIDER_LABELS[provider].name}`;
    tone = 'border-emerald-300/25 bg-emerald-400/10 text-emerald-50';
  }
  return (
    <div className={`flex h-8 items-center gap-2 rounded-full border px-3 text-[11px] font-semibold tracking-wide backdrop-blur-md ${tone} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${provider === 'demo' ? 'bg-amber-300' : unavailable ? 'bg-rose-400' : 'bg-emerald-300'}`} />
      {text}
    </div>
  );
}

export function Header() {
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  return (
    <header className="pointer-events-auto relative z-20 flex items-center justify-between gap-3 px-4 pt-[calc(var(--safe-top)+14px)] sm:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <LogoGlyph className="h-9 w-9 shrink-0 drop-shadow-[0_4px_18px_rgba(139,92,246,0.55)]" />
        <div className="min-w-0 leading-none">
          <h1 className="text-[26px] text-white" aria-label={APP_NAME}>
            <Wordmark />
          </h1>
          <p className="mt-1 hidden truncate text-[11px] font-medium text-haze/70 md:block">{TAGLINE}</p>
        </div>
      </div>
      <ModeChip className="absolute left-1/2 hidden -translate-x-1/2 lg:flex" />
      <div className="flex items-center gap-2">
        <StatusPill />
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="glass grid h-9 w-9 place-items-center rounded-full text-white/85 transition hover:text-white active:scale-95"
          aria-label="Open settings"
        >
          <Settings2 className="h-[18px] w-[18px]" />
        </button>
      </div>
    </header>
  );
}
