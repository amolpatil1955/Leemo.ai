import { rateFromMime, base64ToInt16 } from '@/lib/audio/pcm';
import { isWav, parseWav } from '@/lib/audio/wav';
import { readSse } from '@/lib/text/streams';
import { UpstreamError, upstreamErrorFrom } from './upstream-error';

const API = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_LIVE_WS_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export interface LiveSetupOptions {
  model: string;
  voice: string;
  systemInstruction: string;
}

/**
 * BidiGenerateContentSetup for native-audio Live models (gemini-4-live,
 * gemini-3.8-live): no thinkingConfig / affective dialog / proactivity fields.
 */
export function buildLiveSetup({ model, voice, systemInstruction }: LiveSetupOptions): Record<string, unknown> {
  return {
    model: `models/${model}`,
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
    systemInstruction: { parts: [{ text: systemInstruction }] },
    realtimeInputConfig: {
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
        endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
        prefixPaddingMs: 200,
        silenceDurationMs: 600,
      },
      activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: { slidingWindow: {} },
  };
}

/**
 * Fields the ephemeral token enforces. Everything else (session resumption
 * handle, transcription, history config) stays under client control so
 * reconnects can resume the same conversation.
 */
export const LOCKED_FIELDS = [
  'model',
  'generationConfig.responseModalities',
  'generationConfig.speechConfig',
  'systemInstruction.parts',
  'realtimeInputConfig',
].join(',');

/**
 * The part of the setup bound into the token. The API rejects a token whose
 * setup contains any field that is not listed in the field mask
 * ("BidiGenerateContentSetup contains fields that are not specified in
 * field_mask"), so only the locked fields are sent here; the browser sends
 * the full setup over the WebSocket.
 */
export function lockedSetup(setup: Record<string, unknown>): Record<string, unknown> {
  const { model, generationConfig, systemInstruction, realtimeInputConfig } = setup;
  return { model, generationConfig, systemInstruction, realtimeInputConfig };
}

export interface MintedToken {
  token: string;
  expiresAt: number;
}

/** Mints a single-use, short-lived Live API token (raw REST shape, verified against v1beta). */
export async function mintLiveToken(options: {
  apiKey: string;
  setup: Record<string, unknown>;
  sessionSeconds: number;
  signal?: AbortSignal;
  now?: number;
}): Promise<MintedToken> {
  const now = options.now ?? Date.now();
  const expiresAt = now + (options.sessionSeconds + 120) * 1000;
  const response = await fetch(`${API}/auth_tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
    body: JSON.stringify({
      uses: 1,
      expireTime: new Date(expiresAt).toISOString(),
      newSessionExpireTime: new Date(now + 90_000).toISOString(),
      bidiGenerateContentSetup: lockedSetup(options.setup),
      fieldMask: LOCKED_FIELDS,
    }),
    signal: options.signal,
    cache: 'no-store',
  });
  if (!response.ok) throw await upstreamErrorFrom('Gemini', response);
  const body = (await response.json()) as { name?: string };
  if (!body.name) throw new UpstreamError('upstream', 502, 'Gemini returned no token');
  return { token: body.name, expiresAt };
}

/**
 * Streams Gemini TTS audio (raw PCM16, 24 kHz) for one piece of text.
 * Yields PCM chunks as they arrive so playback can start immediately.
 */
export async function* streamGeminiSpeech(options: {
  apiKey: string;
  model: string;
  voice: string;
  text: string;
  signal?: AbortSignal;
}): AsyncGenerator<{ pcm: Int16Array; rate: number }> {
  const response = await fetch(`${API}/models/${encodeURIComponent(options.model)}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: options.text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: options.voice } } },
      },
    }),
    signal: options.signal,
    cache: 'no-store',
  });
  if (!response.ok || !response.body) throw await upstreamErrorFrom('Gemini TTS', response);

  for await (const event of readSse(response.body, options.signal)) {
    let payload: {
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>;
      error?: { message?: string };
    };
    try {
      payload = JSON.parse(event.data);
    } catch {
      continue;
    }
    if (payload.error) throw new UpstreamError('upstream', 502, `Gemini TTS: ${payload.error.message ?? 'error'}`);
    for (const part of payload.candidates?.[0]?.content?.parts ?? []) {
      const data = part.inlineData?.data;
      if (!data) continue;
      yield decodeSpeechPart(data, part.inlineData?.mimeType);
    }
  }
}

/** Handles both headerless L16 and WAV payloads defensively. */
export function decodeSpeechPart(base64: string, mimeType?: string): { pcm: Int16Array; rate: number } {
  const pcm = base64ToInt16(base64);
  const bytes = new Uint8Array(pcm.buffer);
  if (isWav(bytes) || /wav/i.test(mimeType ?? '')) {
    try {
      const wav = parseWav(bytes);
      return { pcm: wav.samples, rate: wav.sampleRate };
    } catch {
      /* fall through to raw PCM */
    }
  }
  return { pcm, rate: rateFromMime(mimeType, 24_000) };
}
