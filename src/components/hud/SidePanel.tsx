'use client';

import { forwardRef, useEffect, useRef } from 'react';
import { MessageSquareText, ShieldCheck, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { GEMINI_VOICES, LANGUAGE_LABELS, ORPHEUS_VOICES, PROVIDER_LABELS, TTS_ENGINE_LABELS } from '@/lib/config';
import { useAppStore } from '@/store/app-store';
import { STATE_LABELS } from './state';

function Transcript() {
  const transcript = useAppStore((s) => s.transcript);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [transcript]);

  if (!transcript.length) {
    return (
      <div className="flex h-full min-h-60 flex-col items-center justify-center gap-3 px-8 py-10 text-center">
        <div className="grid size-10 place-items-center rounded-xl border bg-muted">
          <MessageSquareText className="size-5 text-muted-foreground" />
        </div>
        <div>
          <p className="text-sm font-medium">No conversation yet</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            What you and Leemo say appears here in real time. It is never stored and disappears when you leave.
          </p>
        </div>
      </div>
    );
  }
  return (
    <ol data-testid="transcript" className="space-y-4 p-4">
      {transcript.map((entry) => (
        <li key={entry.id} className={`flex animate-rise flex-col ${entry.role === 'user' ? 'items-end' : 'items-start'}`}>
          <span className="mb-1 px-1 text-[11px] font-medium text-muted-foreground">{entry.role === 'user' ? 'You' : 'Leemo'}</span>
          <p
            className={`max-w-[92%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm leading-relaxed transition-opacity ${
              entry.role === 'user' ? 'rounded-br-md bg-brand/85 text-brand-foreground' : 'rounded-bl-md border bg-muted'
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
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-right text-[13px]">{value}</dd>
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
        ? (ORPHEUS_VOICES.find((v) => v.id === settings.orpheusVoice)?.label ?? settings.orpheusVoice)
        : (GEMINI_VOICES.find((v) => v.id === settings.geminiVoice)?.label ?? settings.geminiVoice);
  const model =
    provider === 'gemini'
      ? (providers?.gemini.model ?? '—')
      : provider === 'groq'
        ? `${providers?.groq.sttModel ?? 'Whisper'} → ${providers?.groq.chatModel ?? 'GPT-OSS'}`
        : 'None (local)';

  return (
    <div className="p-4 pt-2">
      <dl className="divide-y">
        <Row label="Provider" value={PROVIDER_LABELS[provider].name} />
        <Row label="Model" value={model} />
        {provider === 'groq' && <Row label="Speech engine" value={TTS_ENGINE_LABELS[settings.ttsEngine]} />}
        <Row label="Voice" value={voice} />
        <Row label="Language" value={LANGUAGE_LABELS[settings.language]} />
        <Row label="Status" value={muted && state === 'listening' ? 'Mic muted' : STATE_LABELS[state].replace('…', '')} />
        <Row label="Last response" value={latency === null ? '—' : `${(latency / 1000).toFixed(2)} s`} />
        <Row label="Echo guard" value={settings.echoGuard ? 'On' : 'Off'} />
      </dl>
      <div className="mt-4 flex gap-2.5 rounded-xl border bg-muted/50 p-3">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ok" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Audio streams to the selected provider only during a conversation. Leemo AI never records or stores audio or transcripts. API keys stay on the server.
        </p>
      </div>
    </div>
  );
}

function PanelTabs({ onClose }: { onClose?: () => void }) {
  const clear = useAppStore((s) => s.clearTranscript);
  const hasTranscript = useAppStore((s) => s.transcript.length > 0);
  return (
    <Tabs defaultValue="conversation" className="flex min-h-0 flex-1 flex-col gap-0">
      <div className="flex h-13 shrink-0 items-center justify-between gap-2 border-b px-3">
        <TabsList>
          <TabsTrigger value="conversation">Conversation</TabsTrigger>
          <TabsTrigger value="session">Session</TabsTrigger>
        </TabsList>
        <div className="flex items-center gap-1">
          {hasTranscript && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" onClick={clear} aria-label="Clear transcript">
                  <Trash2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Clear transcript</TooltipContent>
            </Tooltip>
          )}
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close transcript">
              <X />
            </Button>
          )}
        </div>
      </div>
      <TabsContent value="conversation" className="min-h-0 flex-1">
        <ScrollArea className="h-full">
          <Transcript />
        </ScrollArea>
      </TabsContent>
      <TabsContent value="session" className="min-h-0 flex-1">
        <ScrollArea className="h-full">
          <SessionDetails />
        </ScrollArea>
      </TabsContent>
    </Tabs>
  );
}

/** Floating glass panel on large screens. */
export const SidePanel = forwardRef<HTMLElement>(function SidePanel(_, ref) {
  return (
    <aside ref={ref} className="glass pointer-events-auto hidden w-90 shrink-0 flex-col overflow-hidden rounded-2xl lg:flex xl:w-95" aria-label="Conversation and session">
      <PanelTabs />
    </aside>
  );
});

/** The same content as a bottom sheet on small screens. */
export function TranscriptSheet() {
  const open = useAppStore((s) => s.transcriptOpen);
  const setOpen = useAppStore((s) => s.setTranscriptOpen);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" showCloseButton={false} className="h-[78dvh] gap-0 rounded-t-3xl p-0 pb-[var(--safe-bottom)] lg:hidden">
        <SheetHeader className="sr-only">
          <SheetTitle>Conversation</SheetTitle>
          <SheetDescription>Live transcript and session details</SheetDescription>
        </SheetHeader>
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
        <PanelTabs onClose={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
