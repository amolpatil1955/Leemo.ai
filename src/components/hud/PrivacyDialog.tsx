'use client';

import { useEffect, useRef } from 'react';
import { KeyRound, Mic, ShieldCheck, Waves, X } from 'lucide-react';
import { PROVIDER_LABELS } from '@/lib/config';
import { getConversationController } from '@/lib/conversation/controller';
import { useAppStore } from '@/store/app-store';

/** Explains microphone use and data handling before the browser permission prompt. */
export function PrivacyDialog() {
  const open = useAppStore((s) => s.privacyOpen);
  const setOpen = useAppStore((s) => s.setPrivacyOpen);
  const provider = useAppStore((s) => s.settings.provider);
  const update = useAppStore((s) => s.updateSettings);
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const accept = () => {
    update({ privacyAccepted: true });
    setOpen(false);
    void getConversationController().start();
  };

  const destination =
    provider === 'demo'
      ? 'In demo mode your voice is processed only on this device.'
      : provider === 'gemini'
        ? 'Your voice is streamed securely to Google Gemini while a conversation is active.'
        : 'Each thing you say is sent securely to Groq (and Google for multilingual speech) while a conversation is active.';

  const items = [
    { icon: Mic, text: 'Leemo only listens during a conversation. You can mute or end it at any time.' },
    { icon: Waves, text: `${destination} Current provider: ${PROVIDER_LABELS[provider].name}.` },
    { icon: ShieldCheck, text: 'Leemo AI does not record or store your audio or conversations.' },
    { icon: KeyRound, text: 'API keys stay on the server. Your browser only receives short-lived session credentials.' },
  ];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
      <div className="relative w-full max-w-[440px] animate-slide-up rounded-2xl border border-line-strong bg-panel p-6 shadow-2xl shadow-black/60">
        <button type="button" onClick={() => setOpen(false)} className="btn-icon absolute right-4 top-4 h-8 w-8" aria-label="Close">
          <X className="h-[18px] w-[18px]" />
        </button>
        <h2 id="privacy-title" className="text-lg font-semibold tracking-tight text-fg">
          Ready to meet Leemo?
        </h2>
        <p className="mt-1 text-sm text-muted">Leemo talks with you by voice, so it needs access to your microphone.</p>
        <ul className="mt-5 space-y-3.5">
          {items.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3 text-[13px] leading-relaxed text-fg/90">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-4 py-2.5 text-sm font-medium text-muted transition hover:bg-elevated hover:text-fg">
            Not now
          </button>
          <button
            ref={primaryRef}
            type="button"
            onClick={accept}
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-strong active:scale-[0.98]"
          >
            Allow microphone & start
          </button>
        </div>
      </div>
    </div>
  );
}
