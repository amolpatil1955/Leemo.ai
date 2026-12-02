import type { LanguageHint, ProviderId, TtsEngine } from '@/lib/config';
import type { AppError } from '@/lib/errors';

export type ProviderStatus = 'connecting' | 'ready' | 'reconnecting' | 'closed';

/**
 * Events every provider emits. The conversation controller maps them onto
 * the shared audio engine and character animation system, so Gemini Live,
 * the Groq pipeline and the Echo demo all drive Leemo identically.
 */
export interface ProviderEvents {
  status(status: ProviderStatus, detail?: { attempt?: number }): void;
  /** Model speech to play now (PCM16 mono). */
  audio(pcm: Int16Array, sampleRate: number): void;
  /** No more audio for the current reply. */
  audioEnd(): void;
  /** The user barged in: stop playback immediately. */
  interrupted(): void;
  /** Provider-side view of whether the user is talking. */
  userSpeech(active: boolean): void;
  /** A reply is being prepared (request in flight / model thinking). */
  thinking(): void;
  transcript(role: 'user' | 'assistant', text: string, final: boolean): void;
  notice(message: string): void;
  /** Fatal: the session cannot continue. */
  error(error: AppError): void;
}

export interface ConnectOptions {
  geminiVoice: string;
  orpheusVoice: string;
  ttsEngine: TtsEngine;
  language: LanguageHint;
}

export interface RealtimeProvider {
  readonly id: ProviderId;
  connect(options: ConnectOptions): Promise<void>;
  /** 16 kHz PCM16 mic frame (already echo-gated by the controller). */
  sendAudio(pcm: Int16Array, level: number): void;
  /** Called when the mic is muted/unmuted by the user. */
  setInputActive(active: boolean): void;
  /** Local playback finished (lets turn-based providers resume listening). */
  playbackEnded(): void;
  disconnect(): void;
}
