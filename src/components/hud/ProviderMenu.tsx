'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from '@/lib/config';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';

/** Provider picker in the top bar. Switching mid-conversation restarts on the new provider. */
export function ProviderMenu() {
  const provider = useAppStore((s) => s.settings.provider);
  const providers = useAppStore((s) => s.providers);
  const providersError = useAppStore((s) => s.providersError);
  const hydrated = useAppStore((s) => s.hydrated);
  const conversation = useAppStore((s) => s.conversation);
  const update = useAppStore((s) => s.updateSettings);
  const { restart } = useConversationActions();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  // Never show a provider status the server has not confirmed.
  const ready = hydrated && (providers || providersError);
  const available = (id: ProviderId) => id === 'demo' || !!providers?.[id].available;
  const active = conversation !== 'idle' && conversation !== 'disconnected';
  const tag = (id: ProviderId) => (id === 'demo' ? 'No AI' : available(id) ? 'Real AI' : 'Not configured');

  const choose = (id: ProviderId) => {
    setOpen(false);
    if (id === provider || !available(id)) return;
    update({ provider: id, providerChosen: true });
    if (active) void restart();
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={!ready}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`AI provider: ${PROVIDER_LABELS[provider].name}`}
        className="flex h-9 items-center gap-2 rounded-lg border border-line bg-panel-2 pl-3 pr-2 text-[13px] font-medium text-fg transition hover:border-line-strong disabled:opacity-60"
      >
        <span className={`h-1.5 w-1.5 rounded-full ${provider === 'demo' ? 'bg-warn' : available(provider) ? 'bg-ok' : 'bg-bad'}`} />
        <span className="hidden sm:inline">{ready ? PROVIDER_LABELS[provider].name : 'Loading…'}</span>
        <span className="sm:hidden">{ready ? PROVIDER_LABELS[provider].short : '…'}</span>
        {ready && (
          <span data-testid="mode-badge" className="hidden rounded border border-line-strong px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-muted md:inline">
            {providersError && !providers ? 'Server unreachable' : tag(provider)}
          </span>
        )}
        <ChevronDown className="h-4 w-4 text-subtle" />
      </button>

      {open && (
        <div
          role="radiogroup"
          aria-label="AI provider"
          className="absolute left-0 top-[calc(100%+6px)] z-40 w-[300px] animate-slide-up rounded-xl border border-line-strong bg-elevated p-1.5 shadow-2xl shadow-black/50 sm:left-auto sm:right-0"
        >
          {PROVIDER_IDS.map((id) => {
            const ok = available(id);
            const selected = id === provider;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={PROVIDER_LABELS[id].name}
                disabled={!ok}
                onClick={() => choose(id)}
                className="flex w-full items-start gap-3 rounded-lg p-2.5 text-left transition hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center">{selected && <Check className="h-4 w-4 text-accent" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-fg">{PROVIDER_LABELS[id].name}</span>
                    <span className={`text-[10px] font-medium uppercase tracking-wide ${id === 'demo' ? 'text-warn' : ok ? 'text-ok' : 'text-bad'}`}>{tag(id)}</span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">{PROVIDER_LABELS[id].blurb}</span>
                </span>
              </button>
            );
          })}
          {active && <p className="px-2.5 pb-1.5 pt-1 text-[11px] text-subtle">Switching restarts the current conversation.</p>}
        </div>
      )}
    </div>
  );
}
