'use client';

import { useEffect, useRef, useState } from 'react';
import { MessageSquareText, ShieldCheck, Trash2, X } from 'lucide-react';
import { GEMINI_VOICES, LANGUAGE_LABELS, ORPHEUS_VOICES, PROVIDER_LABELS, TTS_ENGINE_LABELS } from '@/lib/config';
import { useAppStore } from '@/store/app-store';
import { STATE_LABELS } from './state';

function Transcript() {
  const transcript = useAppStore((s) => s.transcript);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [transcript]);

  if (!transcript.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
        <div className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-panel-2">
          <MessageSquareText className="h-5 w-5 text-subtle" />
        </div>
        <div>
          <p className="text-sm font-medium text-fg">No conversation yet</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">What you and Leemo say appears here in real time. It is never stored and disappears when you leave.</p>
        </div>
      </div>
    );
  }
  return (
    <ol data-testid="transcript" className="space-y-4 px-4 py-4">
      {transcript.map((entry) => (
        <li key={entry.id} className={`flex flex-col ${entry.role === 'user' ? 'items-end' : 'items-start'}`}>
          <span className="mb-1 text-[11px] font-medium uppercase tracking-wide text-subtle">{entry.role === 'user' ? 'You' : 'Leemo'}</span>
          <p
            className={`max-w-[92%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm leading-relaxed ${
              entry.role === 'user' ? 'bg-accent-soft text-fg' : 'border border-line bg-panel-2 text-fg'
            } ${entry.final ? '' : 'opacity-80'}`}
          >
            {entry.text}
          </p>
        </li>
      ))}
      <div ref={end} />
    </ol>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="truncate text-right text-[13px] text-fg">{value}</dd>
    </div>
  );
}

function SessionDetails() {
  const settings = useAppStore((s) => s.settings);
  const providers = useAppStore((s) => s.providers);
  const state = useAppStore((s) => s.conversation);
  const latency = useAppStore((s) => s.lastLatencyMs);
  const muted = useAppStore((s) => s.micMuted);
  const provider = settings.provider;
  const voice =
    provider === 'demo'
      ? 'Your own voice, pitched up'
      : provider === 'groq' && settings.ttsEngine === 'groq'
        ? ORPHEUS_VOICES.find((v) => v.id === settings.orpheusVoice)?.label ?? settings.orpheusVoice
        : GEMINI_VOICES.find((v) => v.id === settings.geminiVoice)?.label ?? settings.geminiVoice;
  const model =
    provider === 'gemini' ? providers?.gemini.model ?? '—' : provider === 'groq' ? `${providers?.groq.sttModel ?? 'Whisper'} → ${providers?.groq.chatModel ?? 'GPT-OSS'}` : 'None (local)';

  return (
    <div className="px-4 py-2">
      <dl className="divide-y divide-line">
        <Row label="Provider" value={PROVIDER_LABELS[provider].name} />
        <Row label="Model" value={model} />
        {provider === 'groq' && <Row label="Speech engine" value={TTS_ENGINE_LABELS[settings.ttsEngine]} />}
        <Row label="Voice" value={voice} />
        <Row label="Language" value={LANGUAGE_LABELS[settings.language]} />
        <Row label="Status" value={muted && state === 'listening' ? 'Mic muted' : STATE_LABELS[state].replace('…', '')} />
        <Row label="Last response" value={latency === null ? '—' : `${(latency / 1000).toFixed(2)} s`} />
        <Row label="Echo guard" value={settings.echoGuard ? 'On' : 'Off'} />
      </dl>
      <div className="mt-4 flex gap-2.5 rounded-xl border border-line bg-panel-2 p-3">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
        <p className="text-xs leading-relaxed text-muted">
          Audio streams to the selected provider only during a conversation. Leemo AI never records or stores audio or transcripts. API keys stay on the server.
        </p>
      </div>
    </div>
  );
}

function PanelBody() {
  const [tab, setTab] = useState<'conversation' | 'session'>('conversation');
  const clear = useAppStore((s) => s.clearTranscript);
  const hasTranscript = useAppStore((s) => s.transcript.length > 0);
  return (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-2">
        <div role="tablist" aria-label="Side panel" className="flex gap-1">
          {(['conversation', 'session'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-[13px] font-medium capitalize transition ${tab === t ? 'bg-elevated text-fg' : 'text-muted hover:text-fg'}`}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === 'conversation' && hasTranscript && (
          <button type="button" onClick={clear} className="btn-icon h-8 w-8" aria-label="Clear transcript" title="Clear transcript">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{tab === 'conversation' ? <Transcript /> : <SessionDetails />}</div>
    </>
  );
}

/** Right-hand panel on large screens. */
export function SidePanel() {
  return (
    <aside className="surface hidden w-[360px] shrink-0 flex-col overflow-hidden rounded-2xl lg:flex xl:w-[380px]" aria-label="Conversation and session">
      <PanelBody />
    </aside>
  );
}

/** Bottom sheet with the same content on small screens. */
export function TranscriptSheet() {
  const open = useAppStore((s) => s.transcriptOpen);
  const setOpen = useAppStore((s) => s.setTranscriptOpen);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, setOpen]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/50 lg:hidden" role="dialog" aria-modal="true" aria-label="Conversation">
      <button type="button" className="absolute inset-0" onClick={() => setOpen(false)} aria-label="Close" tabIndex={-1} />
      <div className="relative flex h-[75dvh] w-full animate-slide-up flex-col rounded-t-2xl border-t border-line-strong bg-panel pb-[var(--safe-bottom)]">
        <button type="button" onClick={() => setOpen(false)} className="btn-icon absolute -top-12 right-3 h-9 w-9 bg-panel" aria-label="Close transcript">
          <X className="h-5 w-5" />
        </button>
        <PanelBody />
      </div>
    </div>
  );
}
