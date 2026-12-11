'use client';

import { Settings2 } from 'lucide-react';
import { APP_NAME } from '@/lib/config';
import { useAppStore } from '@/store/app-store';
import { LogoMark, Wordmark } from './Brand';
import { ProviderMenu } from './ProviderMenu';

function ConnectionStatus() {
  const online = useAppStore((s) => s.online);
  const connection = useAppStore((s) => s.connection);
  const attempt = useAppStore((s) => s.reconnectAttempt);

  let label = 'Online';
  let dot = 'bg-ok';
  let pulse = false;
  if (!online) {
    label = 'Offline';
    dot = 'bg-bad';
  } else if (connection === 'connected') {
    label = 'Live';
    pulse = true;
  } else if (connection === 'connecting') {
    label = 'Connecting';
    dot = 'bg-warn';
    pulse = true;
  } else if (connection === 'reconnecting') {
    label = attempt > 1 ? `Reconnecting (${attempt})` : 'Reconnecting';
    dot = 'bg-warn';
    pulse = true;
  } else if (connection === 'error') {
    label = 'Disconnected';
    dot = 'bg-bad';
  }

  return (
    <div className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted" role="status" aria-live="polite">
      <span className={`h-2 w-2 rounded-full ${dot} ${pulse ? 'animate-pulse-soft' : ''}`} />
      <span>{label}</span>
    </div>
  );
}

export function TopBar() {
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-3 pt-[var(--safe-top)] sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <LogoMark className="h-7 w-7 shrink-0" />
        <h1 className="text-[19px] text-fg" aria-label={APP_NAME}>
          <Wordmark />
        </h1>
        <span className="mx-2 hidden h-5 w-px bg-line md:block" />
        <div className="hidden md:block">
          <ProviderMenu />
        </div>
      </div>
      <div className="flex items-center gap-1 sm:gap-2">
        <div className="md:hidden">
          <ProviderMenu />
        </div>
        <ConnectionStatus />
        <button type="button" onClick={() => setSettingsOpen(true)} className="btn-icon h-9 w-9" aria-label="Open settings">
          <Settings2 className="h-[18px] w-[18px]" />
        </button>
      </div>
    </header>
  );
}
