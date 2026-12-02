'use client';

import { useCallback } from 'react';
import { getConversationController } from '@/lib/conversation/controller';
import { useAppStore } from '@/store/app-store';

/** Stable callbacks for starting, muting and ending conversations. */
export function useConversationActions() {
  const start = useCallback(() => {
    const state = useAppStore.getState();
    if (!state.settings.privacyAccepted) {
      state.setPrivacyOpen(true);
      return;
    }
    void getConversationController().start();
  }, []);

  const stop = useCallback(() => {
    void getConversationController().stop();
  }, []);

  const toggleMute = useCallback(() => {
    getConversationController().toggleMute();
  }, []);

  /** Mic button: start when idle, otherwise mute/unmute. */
  const primary = useCallback(() => {
    const { conversation } = useAppStore.getState();
    if (conversation === 'idle' || conversation === 'disconnected') start();
    else if (conversation !== 'connecting') toggleMute();
  }, [start, toggleMute]);

  /** Restart with current settings (used after switching provider). */
  const restart = useCallback(async () => {
    const controller = getConversationController();
    if (!controller.active) return;
    await controller.stop();
    await controller.start();
  }, []);

  return { start, stop, toggleMute, primary, restart };
}
