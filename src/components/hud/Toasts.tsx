'use client';

import { Info, RotateCcw, Settings2, TriangleAlert, X } from 'lucide-react';
import { describeError } from '@/lib/errors';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';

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
    <div className="pointer-events-none relative z-30 mt-3 flex flex-col items-center gap-2 px-4">
      {!online && (
        <div className="glass pointer-events-auto flex animate-fade-up items-center gap-2 rounded-full px-4 py-2 text-sm text-rose-100">
          <TriangleAlert className="h-4 w-4 text-rose-300" /> You are offline. Leemo will reconnect when you are back.
        </div>
      )}
      {error && description && (
        <div role="alert" className="glass pointer-events-auto w-full max-w-md animate-fade-up rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rose-500/15 text-rose-300">
              <TriangleAlert className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-white">{description.title}</p>
              <p className="mt-0.5 text-sm text-white/70">
                {error.message}
                {wait ? ` Try again in about ${wait} s.` : ''}
              </p>
              <div className="mt-3 flex gap-2">
                {description.action === 'retry' && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      start();
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-ink-900 transition hover:bg-white/90"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Try again
                  </button>
                )}
                {description.action === 'settings' && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-ink-900 transition hover:bg-white/90"
                  >
                    <Settings2 className="h-3.5 w-3.5" /> Open settings
                  </button>
                )}
              </div>
            </div>
            <button type="button" onClick={() => setError(null)} className="rounded-full p-1 text-white/50 hover:text-white" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      {notice && !error && (
        <div className="glass flex animate-fade-up items-center gap-2 rounded-full px-4 py-2 text-sm text-white/85" role="status">
          <Info className="h-4 w-4 text-sky-300" /> {notice}
        </div>
      )}
    </div>
  );
}
