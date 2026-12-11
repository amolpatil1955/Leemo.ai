'use client';

import { CircleAlert, Info, RotateCcw, Settings2, WifiOff, X } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { describeError } from '@/lib/errors';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';

/** Errors, notices and offline state, floating below the top bar. */
export function Toasts() {
  const error = useAppStore((s) => s.error);
  const notice = useAppStore((s) => s.notice);
  const online = useAppStore((s) => s.online);
  const setError = useAppStore((s) => s.setError);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const { start } = useConversationActions();

  const description = error ? describeError(error.code) : null;
  const wait = error?.retryAfterSeconds;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+84px)] z-30 flex flex-col items-center gap-2 px-3">
      {!online && (
        <Alert className="glass pointer-events-auto w-full max-w-md animate-rise">
          <WifiOff />
          <AlertTitle>You are offline</AlertTitle>
          <AlertDescription>Leemo will reconnect when you are back online.</AlertDescription>
        </Alert>
      )}
      {error && description && (
        <Alert variant="destructive" className="glass pointer-events-auto w-full max-w-md animate-rise pr-10">
          <CircleAlert />
          <AlertTitle>{description.title}</AlertTitle>
          <AlertDescription>
            <p>
              {error.message}
              {wait ? ` Try again in about ${wait} s.` : ''}
            </p>
            {description.action !== 'none' && (
              <div className="mt-2.5 flex gap-2">
                {description.action === 'retry' && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setError(null);
                      start();
                    }}
                  >
                    <RotateCcw /> Try again
                  </Button>
                )}
                {description.action === 'settings' && (
                  <Button size="sm" onClick={() => setSettingsOpen(true)}>
                    <Settings2 /> Open settings
                  </Button>
                )}
              </div>
            )}
          </AlertDescription>
          <Button variant="ghost" size="icon-sm" onClick={() => setError(null)} aria-label="Dismiss" className="absolute right-2 top-2 text-muted-foreground">
            <X />
          </Button>
        </Alert>
      )}
      {notice && !error && (
        <div className="glass flex max-w-md animate-rise items-start gap-2 rounded-xl px-3.5 py-2 text-sm" role="status">
          <Info className="mt-0.5 size-4 shrink-0 text-brand" /> {notice}
        </div>
      )}
    </div>
  );
}
