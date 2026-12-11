'use client';

import { useEffect, useRef } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { characterSignals } from '@/lib/character/signals';
import { AppEffects } from './AppEffects';
import { ControlDock } from './hud/ControlDock';
import { PrivacyDialog } from './hud/PrivacyDialog';
import { SettingsSheet } from './hud/SettingsSheet';
import { SidePanel, TranscriptSheet } from './hud/SidePanel';
import { StageOverlay } from './hud/StageOverlay';
import { TapRipple } from './hud/TapRipple';
import { Toasts } from './hud/Toasts';
import { TopBar } from './hud/TopBar';
import { Stage } from './stage/Stage';

/**
 * Leemo's 3D stage fills the screen; the HUD floats above it as frosted
 * glass: top bar, side panel (large screens) and the control dock. The
 * camera keeps Leemo centred in whatever space the panels leave free.
 */
export default function LeemoApp() {
  const top = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const measure = () => {
      const h = window.innerHeight;
      const w = window.innerWidth;
      const t = top.current?.getBoundingClientRect();
      const d = dock.current?.getBoundingClientRect();
      const p = panel.current?.getBoundingClientRect();
      characterSignals.viewport = {
        top: t ? t.bottom + 8 : 0,
        bottom: d ? h - d.top + 8 : 0,
        right: p && p.width > 0 ? w - p.left + 8 : 0,
      };
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [top.current, dock.current, panel.current]) if (el) observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <TooltipProvider delayDuration={250}>
      <main className="relative h-dvh w-full select-none overflow-hidden bg-background">
        <div className="absolute inset-0">
          <Stage />
        </div>

        <div className="pointer-events-none absolute inset-0 flex flex-col gap-3 p-2 pb-[calc(var(--safe-bottom)+8px)] pt-[calc(var(--safe-top)+8px)] sm:p-3 lg:gap-4 lg:p-4">
          <TopBar ref={top} />
          <div className="flex min-h-0 flex-1 gap-4">
            <div className="relative min-w-0 flex-1 p-1">
              <StageOverlay />
            </div>
            <SidePanel ref={panel} />
          </div>
          <div className="flex gap-4">
            <div className="min-w-0 flex-1">
              <ControlDock ref={dock} />
            </div>
            <div className="hidden w-90 shrink-0 lg:block xl:w-95" aria-hidden="true" />
          </div>
        </div>

        <Toasts />
        <TranscriptSheet />
        <TapRipple />
        <SettingsSheet />
        <PrivacyDialog />
        <AppEffects />
      </main>
    </TooltipProvider>
  );
}
