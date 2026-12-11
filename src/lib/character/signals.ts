import type { ConversationState } from '@/store/app-store';

export type Reaction = 'pat' | 'boop' | 'ear' | 'tickle' | 'tail' | 'highfive' | 'sparkle' | 'hello';

/**
 * Mutable, render-loop-friendly state shared between the conversation
 * controller and the 3D character. Writing here never triggers React
 * re-renders; the scene reads it every frame.
 */
export const characterSignals = {
  state: 'idle' as ConversationState,
  /** Smoothed user mic level (0..1). */
  userLevel: 0,
  /** True while the user is talking. */
  userSpeaking: false,
  /** Pending tap/hello reaction. */
  reaction: null as null | { kind: Reaction; side: 1 | -1; at: number },
  /** Normalized pointer position (-1..1), for eye contact. */
  pointer: { x: 0, y: 0, at: 0 },
  /** Screen area covered by floating HUD panels (px), so the camera can frame Leemo in the free space. */
  viewport: { top: 0, right: 0, bottom: 0 },
};

// Development-only handle for debugging animations from the console / e2e tests.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  (window as unknown as { __leemo?: unknown }).__leemo = { signals: characterSignals };
}

export function triggerReaction(kind: Reaction, side: 1 | -1 = 1): void {
  characterSignals.reaction = { kind, side, at: performance.now() };
}
