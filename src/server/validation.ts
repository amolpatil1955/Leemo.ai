import {
  GEMINI_VOICES,
  LANGUAGE_HINTS,
  LIMITS,
  ORPHEUS_VOICES,
  TTS_ENGINES,
  type LanguageHint,
  type TtsEngine,
} from '@/lib/config';
import type { ChatMessage, SessionRequest } from '@/lib/protocol';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const GEMINI_VOICE_IDS = new Set(GEMINI_VOICES.map((v) => v.id));
const ORPHEUS_VOICE_IDS = new Set(ORPHEUS_VOICES.map((v) => v.id));

export function isGeminiVoice(voice: unknown): voice is string {
  return typeof voice === 'string' && GEMINI_VOICE_IDS.has(voice);
}

export function isOrpheusVoice(voice: unknown): voice is string {
  return typeof voice === 'string' && ORPHEUS_VOICE_IDS.has(voice);
}

export function parseLanguage(value: unknown): LanguageHint {
  if (value === undefined || value === null || value === '') return 'auto';
  if (typeof value === 'string' && (LANGUAGE_HINTS as readonly string[]).includes(value)) return value as LanguageHint;
  throw new ValidationError('Invalid language');
}

export function parseTtsEngine(value: unknown): TtsEngine {
  if (value === undefined || value === null || value === '') return 'auto';
  if (typeof value === 'string' && (TTS_ENGINES as readonly string[]).includes(value)) return value as TtsEngine;
  throw new ValidationError('Invalid speech engine');
}

export function parseSessionRequest(body: unknown): SessionRequest {
  if (!isRecord(body)) throw new ValidationError('Body must be a JSON object');
  const allowed = new Set(['provider', 'voice', 'language']);
  for (const key of Object.keys(body)) if (!allowed.has(key)) throw new ValidationError(`Unexpected field: ${key}`);
  const { provider, voice, language } = body;
  if (provider !== 'gemini' && provider !== 'groq') throw new ValidationError('provider must be "gemini" or "groq"');
  if (voice !== undefined && !isGeminiVoice(voice)) throw new ValidationError('Unknown voice');
  return { provider, voice: voice as string | undefined, language: parseLanguage(language) };
}

/** Validates the client-held conversation history sent with each Groq turn. */
export function parseHistory(raw: unknown): ChatMessage[] {
  if (raw === null || raw === undefined || raw === '') return [];
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) throw new ValidationError('History too large');
    try {
      value = JSON.parse(raw);
    } catch {
      throw new ValidationError('History must be JSON');
    }
  }
  if (!Array.isArray(value)) throw new ValidationError('History must be an array');
  if (value.length > LIMITS.maxHistoryMessages * 2) throw new ValidationError('History too long');
  const messages: ChatMessage[] = [];
  for (const item of value.slice(-LIMITS.maxHistoryMessages)) {
    if (!isRecord(item)) throw new ValidationError('Invalid history item');
    const { role, content } = item;
    if (role !== 'user' && role !== 'assistant') throw new ValidationError('Invalid history role');
    if (typeof content !== 'string') throw new ValidationError('Invalid history content');
    const trimmed = content.slice(0, LIMITS.maxHistoryChars).trim();
    if (trimmed) messages.push({ role, content: trimmed });
  }
  return messages;
}
