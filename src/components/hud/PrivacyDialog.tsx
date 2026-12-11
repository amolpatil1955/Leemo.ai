'use client';

import { KeyRound, Mic, ShieldCheck, Waves } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PROVIDER_LABELS } from '@/lib/config';
import { getConversationController } from '@/lib/conversation/controller';
import { useAppStore } from '@/store/app-store';

/** Explains microphone use and data handling before the browser permission prompt. */
export function PrivacyDialog() {
  const open = useAppStore((s) => s.privacyOpen);
  const setOpen = useAppStore((s) => s.setPrivacyOpen);
  const provider = useAppStore((s) => s.settings.provider);
  const update = useAppStore((s) => s.updateSettings);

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
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 grid size-10 place-items-center rounded-xl bg-brand text-brand-foreground">
            <Mic className="size-5" />
          </div>
          <DialogTitle>Ready to meet Leemo?</DialogTitle>
          <DialogDescription>Leemo talks with you by voice, so it needs access to your microphone.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3.5 py-1">
          {items.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3 text-sm leading-relaxed">
              <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Not now
          </Button>
          <Button onClick={accept} autoFocus className="bg-brand text-brand-foreground hover:bg-brand/90">
            Allow microphone & start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
