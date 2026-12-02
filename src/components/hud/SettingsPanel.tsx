'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Cpu, Headphones, Languages, ShieldCheck, X } from 'lucide-react';
import {
  GEMINI_VOICES,
  LANGUAGE_HINTS,
  LANGUAGE_LABELS,
  ORPHEUS_VOICES,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  QUALITY_LEVELS,
  TTS_ENGINES,
  TTS_ENGINE_LABELS,
  type ProviderId,
} from '@/lib/config';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-haze/60">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-white/75">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-white/10 bg-ink-800/80 px-3 py-2.5 text-sm text-white outline-none transition focus:border-violet-400/60"
      >
        {children}
      </select>
    </label>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm text-white/90">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-white/50">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-white/15 transition peer-checked:bg-violet-500 peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-300" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

export function SettingsPanel() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const update = useAppStore((s) => s.updateSettings);
  const providers = useAppStore((s) => s.providers);
  const conversation = useAppStore((s) => s.conversation);
  const { restart } = useConversationActions();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const active = conversation !== 'idle' && conversation !== 'disconnected';

  const loadDevices = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices?.enumerateDevices();
      setDevices((list ?? []).filter((d) => d.kind === 'audioinput' && d.deviceId));
    } catch {
      setDevices([]);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput' && d.deviceId)))
      .catch(() => setDevices([]));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    navigator.mediaDevices?.addEventListener?.('devicechange', loadDevices);
    return () => {
      window.removeEventListener('keydown', onKey);
      navigator.mediaDevices?.removeEventListener?.('devicechange', loadDevices);
    };
  }, [open, setOpen, loadDevices]);

  if (!open) return null;

  const available = (id: ProviderId) => id === 'demo' || !providers || providers[id].available;

  const chooseProvider = (id: ProviderId) => {
    if (id === settings.provider) return;
    update({ provider: id, providerChosen: true });
    // Switching providers mid-conversation restarts it on the new provider.
    if (active) void restart();
  };

  const ttsAvailable = (engine: (typeof TTS_ENGINES)[number]) =>
    engine === 'auto' || !providers || providers.groq.ttsEngines.includes(engine);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <button type="button" className="absolute inset-0 bg-ink-950/55 backdrop-blur-[2px]" onClick={() => setOpen(false)} aria-label="Close settings" tabIndex={-1} />
      <aside className="glass relative [background:linear-gradient(180deg,rgba(30,24,82,0.97),rgba(10,7,36,0.98))] mt-auto flex max-h-[88dvh] w-full animate-fade-up flex-col rounded-t-3xl sm:mt-0 sm:h-full sm:max-h-none sm:w-[400px] sm:rounded-none sm:rounded-l-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-6 pb-4 pt-5">
          <h2 id="settings-title" className="font-display text-xl font-bold text-white">
            Settings
          </h2>
          <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close settings">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-7 overflow-y-auto px-6 py-5 [scrollbar-width:thin]">
          <Section title="AI provider" icon={<Cpu className="h-3.5 w-3.5" />}>
            <div className="space-y-2" role="radiogroup" aria-label="AI provider">
              {PROVIDER_IDS.map((id) => {
                const selected = settings.provider === id;
                const ok = available(id);
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!ok}
                    onClick={() => chooseProvider(id)}
                    className={`w-full rounded-2xl border p-3.5 text-left transition ${
                      selected ? 'border-violet-400/70 bg-violet-500/15' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                    } ${ok ? '' : 'cursor-not-allowed opacity-50'}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{PROVIDER_LABELS[id].name}</span>
                      <span className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            id === 'demo' ? 'bg-amber-300/15 text-amber-200' : ok ? 'bg-emerald-400/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'
                          }`}
                        >
                          {id === 'demo' ? 'No AI' : ok ? 'Real AI' : 'Not configured'}
                        </span>
                        {selected && <Check className="h-4 w-4 text-violet-300" />}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-white/60">{PROVIDER_LABELS[id].blurb}</span>
                  </button>
                );
              })}
            </div>
            {active && <p className="text-xs text-white/50">Switching provider restarts the conversation.</p>}
          </Section>

          {settings.provider !== 'demo' && (
            <Section title="Voice & language" icon={<Languages className="h-3.5 w-3.5" />}>
              {(settings.provider === 'gemini' || settings.ttsEngine !== 'groq') && (
                <Select label={settings.provider === 'gemini' ? 'Gemini voice' : 'Gemini TTS voice'} value={settings.geminiVoice} onChange={(v) => update({ geminiVoice: v })}>
                  {GEMINI_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              )}
              {settings.provider === 'groq' && (
                <>
                  <Select label="Speech engine" value={settings.ttsEngine} onChange={(v) => update({ ttsEngine: v as typeof settings.ttsEngine })}>
                    {TTS_ENGINES.map((e) => (
                      <option key={e} value={e} disabled={!ttsAvailable(e)}>
                        {TTS_ENGINE_LABELS[e]}
                        {ttsAvailable(e) ? '' : ' (not configured)'}
                      </option>
                    ))}
                  </Select>
                  {settings.ttsEngine !== 'gemini' && (
                    <Select label="Groq Orpheus voice (English)" value={settings.orpheusVoice} onChange={(v) => update({ orpheusVoice: v })}>
                      {ORPHEUS_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </>
              )}
              <Select label="Language" value={settings.language} onChange={(v) => update({ language: v as typeof settings.language })}>
                {LANGUAGE_HINTS.map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_LABELS[l]}
                  </option>
                ))}
              </Select>
              {active && <p className="text-xs text-white/50">Voice and language changes apply to your next conversation.</p>}
            </Section>
          )}

          <Section title="Microphone" icon={<Headphones className="h-3.5 w-3.5" />}>
            <Select label="Input device" value={settings.inputDeviceId ?? ''} onChange={(v) => update({ inputDeviceId: v || null })}>
              <option value="">System default</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </Select>
            <Toggle
              label="Echo guard"
              hint="Stops Leemo from hearing itself on speakers. Turn off with headphones for the fastest interruptions."
              checked={settings.echoGuard}
              onChange={(v) => update({ echoGuard: v })}
            />
          </Section>

          <Section title="Display">
            <Toggle label="Live captions" hint="Shows what you and Leemo say." checked={settings.captions} onChange={(v) => update({ captions: v })} />
            <div>
              <span className="mb-1.5 block text-sm text-white/75">Graphics quality</span>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1">
                {QUALITY_LEVELS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => update({ quality: q })}
                    aria-pressed={settings.quality === q}
                    className={`rounded-lg py-2 text-sm font-semibold capitalize transition ${
                      settings.quality === q ? 'bg-violet-500 text-white shadow' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </Section>

          <Section title="Privacy" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
            <p className="text-sm leading-relaxed text-white/65">
              Leemo AI never records or stores your audio or conversations. Audio is streamed to the selected AI provider only while you
              talk, and API keys stay on the server. Only these preferences are saved in your browser.
            </p>
          </Section>

          {providers && (
            <p className="pb-2 text-[11px] leading-relaxed text-white/35">
              Gemini Live: {providers.gemini.model} · Groq: {providers.groq.chatModel} + {providers.groq.sttModel}
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
