import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  DEFAULT_GEMINI_VOICE,
  DEFAULT_ORPHEUS_VOICE,
  type LanguageHint,
  type ProviderId,
  type QualityLevel,
  type TtsEngine,
} from '@/lib/config';
import type { AppError } from '@/lib/errors';
import type { ProvidersInfo } from '@/lib/protocol';

export type ConversationState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'disconnected';
export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface Settings {
  provider: ProviderId;
  /** True once the user picked a provider (otherwise we follow the server default). */
  providerChosen: boolean;
  geminiVoice: string;
  orpheusVoice: string;
  ttsEngine: TtsEngine;
  language: LanguageHint;
  quality: QualityLevel;
  captions: boolean;
  echoGuard: boolean;
  inputDeviceId: string | null;
  volume: number;
  muted: boolean;
  privacyAccepted: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'gemini',
  providerChosen: false,
  geminiVoice: DEFAULT_GEMINI_VOICE,
  orpheusVoice: DEFAULT_ORPHEUS_VOICE,
  ttsEngine: 'auto',
  language: 'auto',
  quality: 'auto',
  captions: true,
  echoGuard: true,
  inputDeviceId: null,
  volume: 0.9,
  muted: false,
  privacyAccepted: false,
};

export interface Caption {
  /** Stable id per caption bubble (a new one starts on each turn). */
  id: number;
  role: 'user' | 'assistant';
  text: string;
  final: boolean;
  at: number;
}

interface AppState {
  settings: Settings;
  hydrated: boolean;
  conversation: ConversationState;
  connection: ConnectionStatus;
  reconnectAttempt: number;
  micMuted: boolean;
  online: boolean;
  providers: ProvidersInfo | null;
  providersError: boolean;
  error: AppError | null;
  notice: string | null;
  caption: Caption | null;
  settingsOpen: boolean;
  privacyOpen: boolean;
  sessionEndsAt: number | null;

  updateSettings(patch: Partial<Settings>): void;
  setConversation(state: ConversationState): void;
  setConnection(status: ConnectionStatus, attempt?: number): void;
  setMicMuted(muted: boolean): void;
  setOnline(online: boolean): void;
  setProviders(info: ProvidersInfo | null, failed?: boolean): void;
  setError(error: AppError | null): void;
  setNotice(notice: string | null): void;
  setCaption(caption: Caption | null): void;
  setSettingsOpen(open: boolean): void;
  setPrivacyOpen(open: boolean): void;
  setSessionEndsAt(at: number | null): void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SETTINGS,
      hydrated: false,
      conversation: 'idle',
      connection: 'idle',
      reconnectAttempt: 0,
      micMuted: false,
      online: true,
      providers: null,
      providersError: false,
      error: null,
      notice: null,
      caption: null,
      settingsOpen: false,
      privacyOpen: false,
      sessionEndsAt: null,

      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      setConversation: (conversation) => set({ conversation }),
      setConnection: (connection, attempt = 0) => set({ connection, reconnectAttempt: attempt }),
      setMicMuted: (micMuted) => set({ micMuted }),
      setOnline: (online) => set({ online }),
      setProviders: (providers, failed = false) => set({ providers, providersError: failed }),
      setError: (error) => set({ error }),
      setNotice: (notice) => set({ notice }),
      setCaption: (caption) => set({ caption }),
      setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
      setPrivacyOpen: (privacyOpen) => set({ privacyOpen }),
      setSessionEndsAt: (sessionEndsAt) => set({ sessionEndsAt }),
    }),
    {
      name: 'leemo-settings',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // Only preferences are persisted. Conversations and audio are never stored.
      partialize: (state) => ({ settings: state.settings }),
      merge: (persisted, current) => ({
        ...current,
        settings: { ...DEFAULT_SETTINGS, ...((persisted as { settings?: Partial<Settings> } | undefined)?.settings ?? {}) },
      }),
      skipHydration: true,
      onRehydrateStorage: () => () => useAppStore.setState({ hydrated: true }),
    },
  ),
);

/** Non-reactive accessor for imperative code. */
export const appStore = {
  get: () => useAppStore.getState(),
};
