'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import {
  GEMINI_VOICES,
  LANGUAGE_HINTS,
  LANGUAGE_LABELS,
  ORPHEUS_VOICES,
  QUALITY_LEVELS,
  TTS_ENGINES,
  TTS_ENGINE_LABELS,
  type TtsEngine,
} from '@/lib/config';
import { useAppStore } from '@/store/app-store';

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 py-5 first:pt-0 last:pb-0 sm:grid-cols-[180px_1fr] sm:gap-6">
      <div>
        <h3 className="text-[13px] font-semibold text-fg">{title}</h3>
        {description && <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-subtle">{hint}</span>}
    </label>
  );
}

function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-[13px] text-fg">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-5 w-9 rounded-full bg-line-strong transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

export function SettingsDialog() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const update = useAppStore((s) => s.updateSettings);
  const providers = useAppStore((s) => s.providers);
  const conversation = useAppStore((s) => s.conversation);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const active = conversation !== 'idle' && conversation !== 'disconnected';

  const loadDevices = useCallback(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput' && d.deviceId)))
      .catch(() => setDevices([]));
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    loadDevices();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    navigator.mediaDevices?.addEventListener?.('devicechange', loadDevices);
    return () => {
      window.removeEventListener('keydown', onKey);
      navigator.mediaDevices?.removeEventListener?.('devicechange', loadDevices);
    };
  }, [open, setOpen, loadDevices]);

  if (!open) return null;

  const ttsAvailable = (engine: TtsEngine) => engine === 'auto' || !providers || providers.groq.ttsEngines.includes(engine as 'gemini' | 'groq');
  const usesGeminiVoice = settings.provider === 'gemini' || (settings.provider === 'groq' && settings.ttsEngine !== 'groq');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <button type="button" className="absolute inset-0" onClick={() => setOpen(false)} aria-label="Close settings" tabIndex={-1} />
      <div data-testid="settings-panel" className="relative flex max-h-[90dvh] w-full animate-slide-up flex-col rounded-t-2xl border border-line-strong bg-panel shadow-2xl shadow-black/60 sm:max-w-[680px] sm:rounded-2xl">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <h2 id="settings-title" className="text-[15px] font-semibold text-fg">
            Settings
          </h2>
          <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="btn-icon h-8 w-8" aria-label="Close settings">
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="scroll-thin flex-1 divide-y divide-line overflow-y-auto px-5 py-5 pb-[calc(var(--safe-bottom)+20px)]">
          {settings.provider !== 'demo' && (
            <Section title="Voice & language" description={active ? 'Changes apply to your next conversation.' : 'How Leemo sounds and which language it expects.'}>
              {settings.provider === 'groq' && (
                <Field label="Speech engine" hint="Auto uses Gemini's multilingual voice when available, otherwise Groq Orpheus (English).">
                  <select className="field" value={settings.ttsEngine} onChange={(e) => update({ ttsEngine: e.target.value as TtsEngine })}>
                    {TTS_ENGINES.map((e) => (
                      <option key={e} value={e} disabled={!ttsAvailable(e)}>
                        {TTS_ENGINE_LABELS[e]}
                        {ttsAvailable(e) ? '' : ' (not configured)'}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {usesGeminiVoice && (
                <Field label="Voice">
                  <select className="field" value={settings.geminiVoice} onChange={(e) => update({ geminiVoice: e.target.value })}>
                    {GEMINI_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {settings.provider === 'groq' && settings.ttsEngine !== 'gemini' && (
                <Field label="Groq Orpheus voice (English)">
                  <select className="field" value={settings.orpheusVoice} onChange={(e) => update({ orpheusVoice: e.target.value })}>
                    {ORPHEUS_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Language">
                <select className="field" value={settings.language} onChange={(e) => update({ language: e.target.value as typeof settings.language })}>
                  {LANGUAGE_HINTS.map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_LABELS[l]}
                    </option>
                  ))}
                </select>
              </Field>
            </Section>
          )}

          <Section title="Microphone" description="Input device and echo handling.">
            <Field label="Input device">
              <select className="field" value={settings.inputDeviceId ?? ''} onChange={(e) => update({ inputDeviceId: e.target.value || null })}>
                <option value="">System default</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </Field>
            <Switch
              label="Echo guard"
              hint="Prevents Leemo from hearing itself through speakers. Turn off when using headphones for faster interruptions."
              checked={settings.echoGuard}
              onChange={(v) => update({ echoGuard: v })}
            />
          </Section>

          <Section title="Display" description="Subtitles and 3D rendering quality.">
            <Switch label="Subtitles on stage" hint="Shows the latest line on smaller screens." checked={settings.captions} onChange={(v) => update({ captions: v })} />
            <div>
              <span className="mb-1.5 block text-xs font-medium text-muted">Graphics quality</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-panel-2 p-1">
                {QUALITY_LEVELS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => update({ quality: q })}
                    aria-pressed={settings.quality === q}
                    className={`rounded-md py-1.5 text-[13px] font-medium capitalize transition ${
                      settings.quality === q ? 'bg-elevated text-fg shadow' : 'text-muted hover:text-fg'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </Section>

          <Section title="Privacy">
            <p className="text-[13px] leading-relaxed text-muted">
              Leemo AI never records or stores your audio or conversations. Audio is streamed to the selected AI provider only while you
              talk, and API keys stay on the server. Only these preferences are saved in your browser.
            </p>
          </Section>

          {providers && (
            <p className="pt-4 font-mono text-[11px] text-subtle">
              gemini: {providers.gemini.model} · groq: {providers.groq.chatModel}, {providers.groq.sttModel}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
