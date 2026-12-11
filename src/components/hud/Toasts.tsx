'use client';

import { CircleAlert, Info, RotateCcw, Settings2, WifiOff, X } from 'lucide-react';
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
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+64px)] z-30 flex flex-col items-center gap-2 px-3">
      {!online && (
        <div className="pointer-events-auto flex animate-slide-up items-center gap-2 rounded-lg border border-line-strong bg-elevated px-3.5 py-2 text-[13px] text-fg shadow-xl shadow-black/40">
          <WifiOff className="h-4 w-4 text-bad" /> You are offline. Leemo will reconnect when you are back.
        </div>
      )}
      {error && description && (
        <div role="alert" className="pointer-events-auto w-full max-w-md animate-slide-up rounded-xl border border-line-strong bg-elevated p-4 shadow-xl shadow-black/40">
          <div className="flex items-start gap-3">
            <CircleAlert className="mt-0.5 h-[18px] w-[18px] shrink-0 text-bad" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-fg">{description.title}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
                {error.message}
                {wait ? ` Try again in about ${wait} s.` : ''}
              </p>
              {description.action !== 'none' && (
                <div className="mt-3 flex gap-2">
                  {description.action === 'retry' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        start();
                      }}
                      className="flex items-center gap-1.5 rounded-lg bg-fg px-3 py-1.5 text-xs font-semibold text-bg transition hover:bg-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Try again
                    </button>
                  )}
                  {description.action === 'settings' && (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="flex items-center gap-1.5 rounded-lg bg-fg px-3 py-1.5 text-xs font-semibold text-bg transition hover:bg-white"
                    >
                      <Settings2 className="h-3.5 w-3.5" /> Open settings
                    </button>
                  )}
                </div>
              )}
            </div>
            <button type="button" onClick={() => setError(null)} className="btn-icon h-7 w-7" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      {notice && !error && (
        <div className="flex max-w-md animate-slide-up items-start gap-2 rounded-lg border border-line-strong bg-elevated px-3.5 py-2 text-[13px] text-fg shadow-xl shadow-black/40" role="status">
          <Info className="mt-px h-4 w-4 shrink-0 text-accent" /> {notice}
        </div>
      )}
    </div>
  );
}
