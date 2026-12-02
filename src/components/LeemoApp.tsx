'use client';

import { AppEffects } from './AppEffects';
import { Captions } from './hud/Captions';
import { ControlDock } from './hud/ControlDock';
import { Header, ModeChip } from './hud/Header';
import { PrivacyDialog } from './hud/PrivacyDialog';
import { SettingsPanel } from './hud/SettingsPanel';
import { TapBurst } from './hud/TapBurst';
import { Toasts } from './hud/Toasts';
import { Stage } from './stage/Stage';

/**
 * Full-screen, game-like shell: the 3D room fills the screen and a minimal
 * HUD floats on top (header, status, captions, controls). No chat log, no scrolling.
 */
export default function LeemoApp() {
  return (
    <main className="leemo-backdrop relative h-dvh w-full select-none overflow-hidden">
      <div className="absolute inset-0">
        <Stage />
      </div>
      {/* Soft vignette keeps the HUD legible over the scene. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-ink-950/70 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-ink-950/85 via-ink-950/40 to-transparent" />

      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <Header />
        <div className="mt-3 flex justify-center lg:hidden">
          <ModeChip />
        </div>
        <Toasts />
        <div className="flex-1" />
        <Captions />
        <ControlDock />
      </div>

      <TapBurst />
      <SettingsPanel />
      <PrivacyDialog />
      <AppEffects />
    </main>
  );
}
