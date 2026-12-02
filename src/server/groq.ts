import { parseWav } from '@/lib/audio/wav';
import type { ChatMessage } from '@/lib/protocol';
import { readSse } from '@/lib/text/streams';
import { UpstreamError, upstreamErrorFrom } from './upstream-error';

const API = 'https://api.groq.com/openai/v1';

export interface Transcript {
  text: string;
  language?: string;
  /** True when Whisper most likely heard silence/noise (hallucination guard). */
  likelyNoSpeech: boolean;
}

interface VerboseSegment {
  no_speech_prob?: number;
  avg_logprob?: number;
}

/** Common Whisper hallucinations on near-silent audio. */
const HALLUCINATIONS = [
  /^thank(s| you)( so much)?( for watching)?[.!]?$/i,
  /^(please )?subscribe/i,
  /^subtitles? by/i,
  /^you$/i,
  /^bye[.!]?$/i,
  /^[\p{P}\p{S}\s]*$/u, // punctuation only (Unicode-aware: Devanagari is real speech)
  /^ご視聴ありがとうございました/,
];

export function looksLikeNoSpeech(text: string, segments: VerboseSegment[] | undefined, durationSeconds?: number): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  const segs = segments ?? [];
  const silent = segs.length > 0 && segs.every((s) => (s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.7);
  if (silent) return true;
  const short = (durationSeconds ?? 0) < 2.5 || trimmed.split(/\s+/).length <= 4;
  return short && HALLUCINATIONS.some((re) => re.test(trimmed));
}

export async function transcribe(options: {
  apiKey: string;
  model: string;
  audio: Blob;
  language?: string;
  signal?: AbortSignal;
}): Promise<Transcript> {
  const form = new FormData();
  form.append('file', options.audio, 'speech.wav');
  form.append('model', options.model);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  if (options.language) form.append('language', options.language);
  const response = await fetch(`${API}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${options.apiKey}` },
    body: form,
    signal: options.signal,
    cache: 'no-store',
  });
  if (!response.ok) throw await upstreamErrorFrom('Groq STT', response);
  const body = (await response.json()) as { text?: string; language?: string; duration?: number; segments?: VerboseSegment[] };
  const text = (body.text ?? '').trim();
  return { text, language: body.language, likelyNoSpeech: looksLikeNoSpeech(text, body.segments, body.duration) };
}

/** Model-specific knobs so replies contain no visible reasoning and start fast. */
export function reasoningParams(model: string): Record<string, unknown> {
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: 'low', include_reasoning: false };
  if (model.startsWith('qwen/')) return { reasoning_effort: 'none', reasoning_format: 'hidden' };
  return {};
}

/** Streams assistant text deltas from Groq chat completions (SSE). */
export async function* streamChat(options: {
  apiKey: string;
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const response = await fetch(`${API}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: options.model,
      messages: options.messages,
      stream: true,
      temperature: 0.8,
      max_completion_tokens: 700,
      ...reasoningParams(options.model),
    }),
    signal: options.signal,
    cache: 'no-store',
  });
  if (!response.ok || !response.body) throw await upstreamErrorFrom('Groq chat', response);

  for await (const event of readSse(response.body, options.signal)) {
    if (event.data === '[DONE]') return;
    let chunk: { choices?: Array<{ delta?: { content?: string } }>; x_groq?: { error?: string }; error?: { message?: string } };
    try {
      chunk = JSON.parse(event.data);
    } catch {
      continue;
    }
    if (chunk.error || chunk.x_groq?.error) {
      throw new UpstreamError('upstream', 502, `Groq chat stream error: ${chunk.error?.message ?? chunk.x_groq?.error}`);
    }
    const delta = chunk.choices?.[0]?.delta?.content;
    if (delta) yield delta;
  }
}

/** Groq Orpheus TTS: returns mono PCM16 parsed from the WAV response (English only, <= 200 chars). */
export async function synthesizeOrpheus(options: {
  apiKey: string;
  model: string;
  voice: string;
  text: string;
  signal?: AbortSignal;
}): Promise<{ pcm: Int16Array; rate: number }> {
  const response = await fetch(`${API}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: options.model,
      voice: options.voice,
      input: options.text.slice(0, 200),
      response_format: 'wav',
    }),
    signal: options.signal,
    cache: 'no-store',
  });
  if (!response.ok) throw await upstreamErrorFrom('Groq TTS', response);
  const wav = parseWav(new Uint8Array(await response.arrayBuffer()));
  return { pcm: wav.samples, rate: wav.sampleRate };
}

export function toChatMessages(system: string, history: ChatMessage[], userText: string) {
  return [
    { role: 'system' as const, content: system },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user' as const, content: userText },
  ];
}
