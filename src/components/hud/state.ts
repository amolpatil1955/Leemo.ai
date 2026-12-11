import type { ConversationState } from '@/store/app-store';

/** One colour per conversation state, shared by the HUD and the 3D scene. */
export const STATE_COLORS: Record<ConversationState, string> = {
  idle: '#6d6d78',
  connecting: '#fbbf24',
  listening: '#60a5fa',
  thinking: '#a78bfa',
  speaking: '#7c6cf6',
  disconnected: '#f87171',
};

export const STATE_LABELS: Record<ConversationState, string> = {
  idle: 'Ready',
  connecting: 'Connecting…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking',
  disconnected: 'Disconnected',
};
