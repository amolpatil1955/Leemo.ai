'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  GEMINI_VOICES,
  LANGUAGE_HINTS,
  LANGUAGE_LABELS,
  ORPHEUS_VOICES,
  QUALITY_LEVELS,
  TTS_ENGINES,
  TTS_ENGINE_LABELS,
  type LanguageHint,
  type QualityLevel,
  type TtsEngine,
} from '@/lib/config';
import { useAppStore } from '@/store/app-store';

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground/80">{hint}</p>}
    </div>
  );
}

function SwitchRow({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-0.5">
        <Label htmlFor={id} className="text-sm font-normal">
          {label}
        </Label>
        {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

export function SettingsSheet() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const update = useAppStore((s) => s.updateSettings);
  const providers = useAppStore((s) => s.providers);
  const conversation = useAppStore((s) => s.conversation);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const active = conversation !== 'idle' && conversation !== 'disconnected';

  const loadDevices = useCallback(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default')))
      .catch(() => setDevices([]));
  }, []);

  useEffect(() => {
    if (!open) return;
    loadDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', loadDevices);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', loadDevices);
  }, [open, loadDevices]);

  const ttsAvailable = (engine: TtsEngine) => engine === 'auto' || !providers || providers.groq.ttsEngines.includes(engine as 'gemini' | 'groq');
  const usesGeminiVoice = settings.provider === 'gemini' || (settings.provider === 'groq' && settings.ttsEngine !== 'groq');

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent data-testid="settings-panel" side="right" className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle>Settings</SheetTitle>
          <SheetDescription>{active ? 'Voice and language changes apply to your next conversation.' : 'Personalise how Leemo sounds and behaves.'}</SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-6 px-5 py-5 pb-[calc(var(--safe-bottom)+24px)]">
            {settings.provider !== 'demo' && (
              <>
                <Section title="Voice & language">
                  {settings.provider === 'groq' && (
                    <Field id="tts-engine" label="Speech engine" hint="Auto uses Gemini's multilingual voice when available, otherwise Groq Orpheus (English).">
                      <Select value={settings.ttsEngine} onValueChange={(v) => update({ ttsEngine: v as TtsEngine })}>
                        <SelectTrigger id="tts-engine" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TTS_ENGINES.map((e) => (
                            <SelectItem key={e} value={e} disabled={!ttsAvailable(e)}>
                              {TTS_ENGINE_LABELS[e]}
                              {ttsAvailable(e) ? '' : ' (not configured)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                  {usesGeminiVoice && (
                    <Field id="voice" label="Voice">
                      <Select value={settings.geminiVoice} onValueChange={(v) => update({ geminiVoice: v })}>
                        <SelectTrigger id="voice" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {GEMINI_VOICES.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                  {settings.provider === 'groq' && settings.ttsEngine !== 'gemini' && (
                    <Field id="orpheus-voice" label="Groq Orpheus voice (English)">
                      <Select value={settings.orpheusVoice} onValueChange={(v) => update({ orpheusVoice: v })}>
                        <SelectTrigger id="orpheus-voice" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ORPHEUS_VOICES.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                  <Field id="language" label="Language">
                    <Select value={settings.language} onValueChange={(v) => update({ language: v as LanguageHint })}>
                      <SelectTrigger id="language" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LANGUAGE_HINTS.map((l) => (
                          <SelectItem key={l} value={l}>
                            {LANGUAGE_LABELS[l]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </Section>
                <Separator />
              </>
            )}

            <Section title="Microphone">
              <Field id="input-device" label="Input device">
                <Select value={settings.inputDeviceId ?? 'default'} onValueChange={(v) => update({ inputDeviceId: v === 'default' ? null : v })}>
                  <SelectTrigger id="input-device" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">System default</SelectItem>
                    {devices.map((d, i) => (
                      <SelectItem key={d.deviceId} value={d.deviceId}>
                        {d.label || `Microphone ${i + 1}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <SwitchRow
                id="echo-guard"
                label="Echo guard"
                hint="Prevents Leemo from hearing itself through speakers. Turn off with headphones for faster interruptions."
                checked={settings.echoGuard}
                onChange={(v) => update({ echoGuard: v })}
              />
            </Section>

            <Separator />

            <Section title="Display">
              <SwitchRow id="captions" label="Subtitles on stage" hint="Shows the latest line on smaller screens." checked={settings.captions} onChange={(v) => update({ captions: v })} />
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Graphics quality</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  value={settings.quality}
                  onValueChange={(v) => v && update({ quality: v as QualityLevel })}
                  className="w-full"
                  aria-label="Graphics quality"
                >
                  {QUALITY_LEVELS.map((q) => (
                    <ToggleGroupItem key={q} value={q} className="flex-1 capitalize">
                      {q}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            </Section>

            <Separator />

            <Section title="Privacy">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Leemo AI never records or stores your audio or conversations. Audio is streamed to the selected AI provider only while you talk, and API keys stay on
                the server. Only these preferences are saved in your browser.
              </p>
            </Section>

            {providers && (
              <p className="font-mono text-[11px] text-muted-foreground/70">
                gemini: {providers.gemini.model} · groq: {providers.groq.chatModel}, {providers.groq.sttModel}
              </p>
            )}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
