'use client';

import { AppEffects } from './AppEffects';
import { ControlBar } from './hud/ControlBar';
import { PrivacyDialog } from './hud/PrivacyDialog';
import { SettingsDialog } from './hud/SettingsDialog';
import { SidePanel, TranscriptSheet } from './hud/SidePanel';
import { StageOverlay } from './hud/StageOverlay';
import { TapRipple } from './hud/TapRipple';
import { Toasts } from './hud/Toasts';
import { TopBar } from './hud/TopBar';
import { Stage } from './stage/Stage';

/**
 * App shell:
 *   ┌ TopBar: brand · provider · status · settings ───────────────┐
 *   │ Stage panel (3D Leemo + state overlay)   │ Side panel       │
 *   │                                          │ Conversation /   │
 *   │ Control bar: waveform · volume · mic · end│ Session          │
 *   └──────────────────────────────────────────┴──────────────────┘
 * On small screens the side panel becomes a bottom sheet.
 */
export default function LeemoApp() {
  return (
    <main className="flex h-dvh w-full select-none flex-col overflow-hidden bg-bg">
      <TopBar />
      <div className="flex min-h-0 flex-1 gap-3 p-2 sm:p-3 lg:gap-4 lg:p-4">
        <section className="surface relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl" aria-label="Leemo">
          <div className="relative min-h-0 flex-1">
            <Stage />
            <StageOverlay />
          </div>
          <ControlBar />
        </section>
        <SidePanel />
      </div>

      <Toasts />
      <TranscriptSheet />
      <TapRipple />
      <SettingsDialog />
      <PrivacyDialog />
      <AppEffects />
    </main>
  );
}
