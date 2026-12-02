'use client';

import { useEffect } from 'react';
import { getConversationController } from '@/lib/conversation/controller';
import { fetchProviders } from '@/lib/providers/session-api';
import { useConversationActions } from '@/hooks/useConversationActions';
import { useAppStore } from '@/store/app-store';

/** Side effects that bootstrap the app (no UI). */
export function AppEffects() {
  const { primary, stop } = useConversationActions();

  // Restore saved preferences after hydration (avoids SSR mismatches).
  useEffect(() => {
    void useAppStore.persist.rehydrate();
  }, []);

  // Discover which providers the server has keys for.
  useEffect(() => {
    const controller = new AbortController();
    const load = async (attempt = 0): Promise<void> => {
      try {
        const info = await fetchProviders(controller.signal);
        const store = useAppStore.getState();
        store.setProviders(info);
        const apply = () => {
          const { settings, updateSettings } = useAppStore.getState();
          const current = settings.provider;
          const usable = current === 'demo' || info[current].available;
          if (!settings.providerChosen || !usable) updateSettings({ provider: info.defaultProvider });
        };
        if (useAppStore.getState().hydrated) apply();
        else {
          const unsub = useAppStore.subscribe((s) => {
            if (s.hydrated) {
              unsub();
              apply();
            }
          });
        }
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        if (attempt < 2) setTimeout(() => void load(attempt + 1), 1500 * (attempt + 1));
        else useAppStore.getState().setProviders(null, true);
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  // Network status.
  useEffect(() => {
    const update = () => useAppStore.getState().setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // Keyboard: Space = talk / mute, Escape = end conversation.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, select, textarea, button, [role="dialog"]')) return;
      const { settingsOpen, privacyOpen } = useAppStore.getState();
      if (settingsOpen || privacyOpen) return;
      if (event.code === 'Space' && !event.repeat) {
        event.preventDefault();
        primary();
      } else if (event.key === 'Escape') {
        stop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [primary, stop]);

  // Always release the microphone when the page goes away.
  useEffect(() => {
    const release = () => void getConversationController().stop();
    window.addEventListener('pagehide', release);
    return () => {
      window.removeEventListener('pagehide', release);
      release();
    };
  }, []);

  return null;
}
