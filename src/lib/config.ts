/**
 * Configuration shared by the browser and the server.
 * Never put secrets here: this module ships to the client.
 */

export const APP_NAME = 'Leemo AI';
export const BRAND_WORDMARK = 'leemo';
export const TAGLINE = 'Your AI Friend Comes Alive.';
export const CHARACTER_NAME = 'Leemo';

export const PROVIDER_IDS = ['gemini', 'groq', 'demo'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type AiProviderId = Exclude<ProviderId, 'demo'>;

export const PROVIDER_LABELS: Record<ProviderId, { name: string; short: string; blurb: string }> = {
  gemini: {
    name: 'Gemini Live',
    short: 'Gemini',
    blurb: 'Native speech-to-speech over a live WebSocket. Lowest latency, most natural turn-taking.',
  },
  groq: {
    name: 'Groq',
    short: 'Groq',
    blurb: 'Whisper speech-to-text and a fast GPT-OSS model on GroqCloud, then natural text-to-speech.',
  },
  demo: {
    name: 'Echo demo',
    short: 'Demo',
    blurb: 'No AI. Leemo repeats what you say in a funny voice. Audio never leaves your device.',
  },
};

/** Microphone audio is always captured as 16 kHz mono PCM16 (what Gemini Live and Whisper expect). */
export const MIC_SAMPLE_RATE = 16_000;
/** Capture frame length (512 samples at 16 kHz). */
export const MIC_FRAME_MS = 32;

export interface VoiceOption {
  id: string;
  label: string;
}

/** Prebuilt Gemini voices (shared by Gemini Live and Gemini TTS). */
export const GEMINI_VOICES: VoiceOption[] = [
  { id: 'Puck', label: 'Puck · upbeat' },
  { id: 'Leda', label: 'Leda · youthful' },
  { id: 'Zephyr', label: 'Zephyr · bright' },
  { id: 'Achird', label: 'Achird · friendly' },
  { id: 'Sulafat', label: 'Sulafat · warm' },
  { id: 'Aoede', label: 'Aoede · breezy' },
  { id: 'Kore', label: 'Kore · firm' },
  { id: 'Fenrir', label: 'Fenrir · excitable' },
  { id: 'Laomedeia', label: 'Laomedeia · upbeat' },
  { id: 'Callirrhoe', label: 'Callirrhoe · easy-going' },
  { id: 'Charon', label: 'Charon · informative' },
  { id: 'Orus', label: 'Orus · firm' },
];
export const DEFAULT_GEMINI_VOICE = 'Puck';

/** Groq Orpheus voices (English). */
export const ORPHEUS_VOICES: VoiceOption[] = [
  { id: 'hannah', label: 'Hannah' },
  { id: 'autumn', label: 'Autumn' },
  { id: 'diana', label: 'Diana' },
  { id: 'austin', label: 'Austin' },
  { id: 'daniel', label: 'Daniel' },
  { id: 'troy', label: 'Troy' },
];
export const DEFAULT_ORPHEUS_VOICE = 'hannah';

/** Speech engine used by the Groq pipeline. */
export const TTS_ENGINES = ['auto', 'gemini', 'groq'] as const;
export type TtsEngine = (typeof TTS_ENGINES)[number];
export const TTS_ENGINE_LABELS: Record<TtsEngine, string> = {
  auto: 'Auto (best available)',
  gemini: 'Gemini TTS · multilingual, Hindi',
  groq: 'Groq Orpheus · English',
};

export const LANGUAGE_HINTS = ['auto', 'en', 'hi'] as const;
export type LanguageHint = (typeof LANGUAGE_HINTS)[number];
export const LANGUAGE_LABELS: Record<LanguageHint, string> = {
  auto: 'Auto-detect (English · Hindi · Hinglish)',
  en: 'English',
  hi: 'Hindi / Hinglish',
};

export const QUALITY_LEVELS = ['auto', 'high', 'low'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export const LIMITS = {
  /** Conversation turns kept as context for the Groq pipeline. */
  maxHistoryMessages: 12,
  maxHistoryChars: 1_200,
  /** Longest utterance the Groq pipeline will upload. */
  maxUtteranceSeconds: 30,
  /** 16 kHz * 2 bytes * 30 s + header, with headroom. */
  maxAudioBytes: 1_100_000,
  /** End the session after this long without the user speaking. */
  idleTimeoutSeconds: 180,
} as const;
