'use client';

import { useEffect, useRef } from 'react';
import { Lock, Mic, ShieldCheck, Sparkles, X } from 'lucide-react';
import { PROVIDER_LABELS } from '@/lib/config';
import { getConversationController } from '@/lib/conversation/controller';
import { useAppStore } from '@/store/app-store';

/** Explains microphone use and data handling before the browser permission prompt. */
export function PrivacyDialog() {
  const open = useAppStore((s) => s.privacyOpen);
  const setOpen = useAppStore((s) => s.setPrivacyOpen);
  const accepted = useAppStore((s) => s.settings.privacyAccepted);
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
      ? 'In the Echo demo your voice is processed only on this device.'
      : provider === 'gemini'
        ? 'Your voice streams securely to Google Gemini only while a conversation is active.'
        : 'Each thing you say is sent securely to Groq (and Google for multilingual speech) only while a conversation is active.';

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
      <div className="glass w-full max-w-md animate-fade-up rounded-3xl p-6">
        <div className="flex items-start justify-between">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-violet-500 to-sky-500 shadow-lg">
            <Mic className="h-6 w-6 text-white" />
          </div>
          <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-white/50 hover:text-white" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <h2 id="privacy-title" className="mt-4 font-display text-2xl font-bold text-white">
          {accepted ? 'Microphone & privacy' : 'Ready to meet Leemo?'}
        </h2>
        <p className="mt-1 text-sm text-white/70">Leemo talks with you by voice, so it needs your microphone.</p>
        <ul className="mt-5 space-y-3 text-sm text-white/80">
          <li className="flex gap-3">
            <Mic className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
            <span>Leemo only listens during a conversation. Mute or end it anytime.</span>
          </li>
          <li className="flex gap-3">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-fuchsia-300" />
            <span>
              {destination} Current mode: <strong className="text-white">{PROVIDER_LABELS[provider].name}</strong>.
            </span>
          </li>
          <li className="flex gap-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <span>Leemo AI does not record or store your audio or conversations. Nothing is saved after you hang up.</span>
          </li>
          <li className="flex gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
            <span>API keys stay on our server. Your browser only gets short-lived session credentials.</span>
          </li>
        </ul>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
          <button
            ref={primaryRef}
            type="button"
            onClick={accept}
            className="brand-gradient flex-1 rounded-full px-5 py-3 text-sm font-bold text-white shadow-[0_10px_30px_-8px_rgba(139,92,246,0.8)] transition hover:brightness-110 active:scale-[0.98]"
          >
            {accepted ? 'Start talking' : 'Allow microphone & start'}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-full px-5 py-3 text-sm font-semibold text-white/70 transition hover:bg-white/5 hover:text-white"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
