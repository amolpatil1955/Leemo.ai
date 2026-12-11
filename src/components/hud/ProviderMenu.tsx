'use client';

import { ChevronDown, Cpu } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from '@/lib/config';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';

/** AI provider switcher. Switching during a conversation restarts it on the new provider. */
export function ProviderMenu() {
  const provider = useAppStore((s) => s.settings.provider);
  const providers = useAppStore((s) => s.providers);
  const providersError = useAppStore((s) => s.providersError);
  const hydrated = useAppStore((s) => s.hydrated);
  const conversation = useAppStore((s) => s.conversation);
  const update = useAppStore((s) => s.updateSettings);
  const { restart } = useConversationActions();

  // Never show a provider status the server has not confirmed.
  const ready = hydrated && (!!providers || providersError);
  const available = (id: ProviderId) => id === 'demo' || !!providers?.[id].available;
  const active = conversation !== 'idle' && conversation !== 'disconnected';
  const tag = (id: ProviderId) => (id === 'demo' ? 'No AI' : available(id) ? 'Real AI' : 'Not configured');
  const dot = (id: ProviderId) => (id === 'demo' ? 'bg-warn' : available(id) ? 'bg-ok' : 'bg-bad');

  const choose = (value: string) => {
    const id = value as ProviderId;
    if (id === provider || !available(id)) return;
    update({ provider: id, providerChosen: true });
    if (active) void restart();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={!ready}>
        <Button variant="ghost" size="lg" aria-label={`AI provider: ${PROVIDER_LABELS[provider].name}`} className="gap-2 px-2.5 font-medium">
          <span className={`size-1.5 rounded-full ${dot(provider)}`} />
          <span className="hidden sm:inline">{ready ? PROVIDER_LABELS[provider].name : 'Loading…'}</span>
          <span className="sm:hidden">{ready ? PROVIDER_LABELS[provider].short : '…'}</span>
          {ready && (
            <Badge variant="secondary" data-testid="mode-badge" className="hidden md:inline-flex">
              {providersError && !providers ? 'Server unreachable' : tag(provider)}
            </Badge>
          )}
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="w-80 p-1.5">
        <DropdownMenuLabel className="flex items-center gap-2 text-xs text-muted-foreground">
          <Cpu className="size-3.5" /> AI provider
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={provider} onValueChange={choose}>
          {PROVIDER_IDS.map((id) => (
            <DropdownMenuRadioItem key={id} value={id} disabled={!available(id)} aria-label={PROVIDER_LABELS[id].name} className="items-start py-2">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{PROVIDER_LABELS[id].name}</span>
                  <Badge variant={id === 'demo' ? 'outline' : available(id) ? 'secondary' : 'destructive'} className="text-[10px]">
                    {tag(id)}
                  </Badge>
                </span>
                <span className="text-xs leading-relaxed text-muted-foreground">{PROVIDER_LABELS[id].blurb}</span>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {active && (
          <>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-xs text-muted-foreground">Switching restarts the current conversation.</p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
