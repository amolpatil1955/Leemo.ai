'use client';

import { forwardRef } from 'react';
import { Settings2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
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
    <Badge variant="outline" role="status" aria-live="polite" className="h-7 gap-1.5 rounded-full border-border/70 bg-background/30 px-2.5 text-xs font-medium">
      <span className={`size-1.5 rounded-full ${dot} ${pulse ? 'animate-pulse-soft' : ''}`} />
      <span>{label}</span>
    </Badge>
  );
}

export const TopBar = forwardRef<HTMLElement>(function TopBar(_, ref) {
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  return (
    <header ref={ref} className="glass pointer-events-auto flex h-14 shrink-0 items-center justify-between gap-2 rounded-2xl pl-3 pr-2 sm:pl-4">
      <div className="flex min-w-0 items-center gap-2">
        <LogoMark className="size-7 shrink-0" />
        <h1 className="text-lg text-foreground" aria-label={APP_NAME}>
          <Wordmark />
        </h1>
        <Separator orientation="vertical" className="mx-1.5 hidden h-5! sm:block" />
        <ProviderMenu />
      </div>
      <div className="flex items-center gap-1.5">
        <ConnectionStatus />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-lg" onClick={() => setSettingsOpen(true)} aria-label="Open settings">
              <Settings2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
});
