/**
 * Wire types shared by the API routes and the browser.
 */
import type { AiProviderId, LanguageHint, TtsEngine } from './config';

export interface ProvidersInfo {
  gemini: { available: boolean; model: string };
  groq: { available: boolean; chatModel: string; sttModel: string; ttsEngines: Array<Exclude<TtsEngine, 'auto'>> };
  defaultProvider: AiProviderId | 'demo';
  maxSessionSeconds: number;
}

export interface SessionRequest {
  provider: AiProviderId;
  voice?: string;
  language?: LanguageHint;
}

export interface GeminiSessionResponse {
  provider: 'gemini';
  token: string;
  model: string;
  wsUrl: string;
  /** Full setup the client sends; locked fields are enforced by the token anyway. */
  setup: Record<string, unknown>;
  expiresAt: number;
  maxSessionSeconds: number;
}

export interface GroqSessionResponse {
  provider: 'groq';
  sessionToken: string;
  expiresAt: number;
  maxSessionSeconds: number;
  maxTurns: number;
}

export type SessionResponse = GeminiSessionResponse | GroqSessionResponse;

export interface ApiErrorBody {
  error: { code: string; message: string; retryAfterSeconds?: number };
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Events streamed (NDJSON) by POST /api/groq/turn. */
export type TurnEvent =
  | { t: 'transcript'; text: string; language?: string }
  | { t: 'empty' }
  | { t: 'text'; delta: string }
  | { t: 'audio'; rate: number; data: string }
  | { t: 'notice'; message: string }
  | { t: 'done'; text: string; timings: Record<string, number> }
  | { t: 'error'; code: string; message: string };
