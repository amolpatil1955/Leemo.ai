import { DEFAULT_GEMINI_VOICE, DEFAULT_ORPHEUS_VOICE, LIMITS, MIC_SAMPLE_RATE } from '@/lib/config';
import type { TurnEvent } from '@/lib/protocol';
import { isWav, parseWav } from '@/lib/audio/wav';
import { hasDevanagari } from '@/lib/text/speech-chunker';
import { serverEnv } from '@/server/env';
import { streamGeminiSpeech } from '@/server/gemini';
import { streamChat, synthesizeOrpheus, transcribe } from '@/server/groq';
import { clientIp, isAllowedOrigin, jsonError } from '@/server/http';
import { buildPersona } from '@/server/persona';
import { rateLimit } from '@/server/rate-limit';
import { verifySession } from '@/server/session-token';
import { runTurn, type SpeechPiece } from '@/server/turn-pipeline';
import { UpstreamError } from '@/server/upstream-error';
import { ValidationError, isGeminiVoice, isOrpheusVoice, parseHistory, parseLanguage, parseTtsEngine } from '@/server/validation';

export const maxDuration = 60;

/**
 * One conversational turn on the Groq pipeline:
 * WAV utterance -> Whisper STT -> GPT-OSS (streamed) -> sentence-level TTS,
 * streamed back as NDJSON so playback starts on the first sentence.
 * Nothing is stored: audio and text only live for the duration of the request.
 */
export async function POST(request: Request) {
  const env = serverEnv();
  if (!isAllowedOrigin(request, env)) return jsonError(403, 'forbidden', 'Cross-origin requests are not allowed');
  if (!env.groqApiKey) return jsonError(503, 'provider-unconfigured', 'Groq is not configured on this server');

  const claims = verifySession(request.headers.get('x-leemo-session'), env.sessionSecret);
  if (!claims) return jsonError(401, 'session-expired', 'Session expired, please start again');

  const ip = clientIp(request);
  for (const [key, limit, window] of [
    [`turn:${claims.sid}`, env.turnsPerMinute, 60],
    [`turn-ip:${ip}`, env.turnsPerMinute * 2, 60],
    [`turns-total:${claims.sid}`, env.maxTurnsPerSession, env.maxSessionSeconds + 120],
  ] as const) {
    const result = rateLimit(key, limit, window);
    if (!result.ok) return jsonError(429, 'rate-limited', 'Too many turns, please slow down', result.retryAfterSeconds);
  }

  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > LIMITS.maxAudioBytes + 64_000) return jsonError(413, 'bad-request', 'Audio too large');

  let audio: Blob;
  let history;
  let language;
  let ttsEngine;
  let orpheusVoice = DEFAULT_ORPHEUS_VOICE;
  let geminiVoice = DEFAULT_GEMINI_VOICE;
  try {
    const form = await request.formData();
    const file = form.get('audio');
    if (!(file instanceof Blob)) throw new ValidationError('Missing audio');
    if (file.size > LIMITS.maxAudioBytes) throw new ValidationError('Audio too large');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isWav(bytes)) throw new ValidationError('Audio must be WAV');
    const wav = parseWav(bytes);
    if (wav.sampleRate !== MIC_SAMPLE_RATE || wav.channels !== 1) throw new ValidationError('Audio must be 16 kHz mono');
    const seconds = wav.samples.length / wav.sampleRate;
    if (seconds < 0.2 || seconds > LIMITS.maxUtteranceSeconds + 1) throw new ValidationError('Audio length out of range');
    audio = new Blob([bytes], { type: 'audio/wav' });
    history = parseHistory(form.get('history'));
    language = parseLanguage(form.get('language') ?? undefined);
    ttsEngine = parseTtsEngine(form.get('tts') ?? undefined);
    const voice = form.get('voice');
    if (voice !== null && voice !== '') {
      if (!isOrpheusVoice(voice)) throw new ValidationError('Unknown voice');
      orpheusVoice = voice;
    }
    const gVoice = form.get('geminiVoice');
    if (gVoice !== null && gVoice !== '') {
      if (!isGeminiVoice(gVoice)) throw new ValidationError('Unknown voice');
      geminiVoice = gVoice;
    }
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(400, 'bad-request', error.message);
    return jsonError(400, 'bad-request', 'Invalid form data');
  }

  const geminiTts = Boolean(env.geminiApiKey);
  const engine = ttsEngine === 'auto' ? (geminiTts ? 'gemini' : 'groq') : ttsEngine === 'gemini' && !geminiTts ? 'groq' : ttsEngine;
  const devanagariOk = engine === 'gemini';
  const system = buildPersona({ mode: 'pipeline', devanagariOk, language });

  const abort = new AbortController();
  request.signal.addEventListener('abort', () => abort.abort(), { once: true });
  const encoder = new TextEncoder();

  type Voice = 'gemini' | 'groq';
  const synth = (voice: Voice, text: string, signal: AbortSignal): AsyncIterable<SpeechPiece> =>
    voice === 'gemini'
      ? streamGeminiSpeech({ apiKey: env.geminiApiKey, model: env.geminiTtsModel, voice: geminiVoice, text, signal })
      : (async function* () {
          yield await synthesizeOrpheus({ apiKey: env.groqApiKey, model: env.groqTtsModel, voice: orpheusVoice, text, signal });
        })();

  // If the chosen voice engine fails (quota, terms not accepted, outage), the
  // rest of the reply switches to the other engine instead of going silent.
  let failedEngine: Voice | null = null;
  let notify: (message: string) => void = () => {};
  const speak = (text: string, signal: AbortSignal): AsyncIterable<SpeechPiece> | null => {
    const devanagari = hasDevanagari(text); // Orpheus cannot read Devanagari
    const candidates: Voice[] = [];
    if (engine === 'gemini' || (devanagari && geminiTts)) candidates.push('gemini');
    if (!devanagari) candidates.push('groq');
    if (geminiTts && !candidates.includes('gemini')) candidates.push('gemini');
    const order = candidates.filter((v) => v !== failedEngine).concat(candidates.filter((v) => v === failedEngine));
    if (!order.length) return null;
    return (async function* () {
      for (let i = 0; i < order.length; i++) {
        let yielded = false;
        try {
          for await (const piece of synth(order[i], text, signal)) {
            yielded = true;
            yield piece;
          }
          return;
        } catch (error) {
          if (yielded || signal.aborted || i === order.length - 1) throw error;
          if (failedEngine !== order[i]) {
            failedEngine = order[i];
            const hint = error instanceof UpstreamError && error.code === 'auth' ? ' (check the model terms / key in the provider console)' : '';
            notify(`${order[i] === 'groq' ? 'Groq Orpheus' : 'Gemini'} voice is unavailable${hint}; using ${order[i + 1] === 'groq' ? 'Groq Orpheus' : 'Gemini'} voice instead.`);
          }
        }
      }
    })();
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TurnEvent) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      notify = (message) => emit({ t: 'notice', message });
      try {
        await runTurn(
          { audio, history, system, maxChunkChars: engine === 'groq' ? 190 : 320, lookahead: 2 },
          {
            transcribe: (blob, signal) =>
              transcribe({
                apiKey: env.groqApiKey,
                model: env.groqSttModel,
                audio: blob,
                language: language === 'auto' ? undefined : language,
                signal,
              }),
            chat: (messages, signal) => streamChat({ apiKey: env.groqApiKey, model: env.groqChatModel, messages, signal }),
            speak,
          },
          emit,
          abort.signal,
        );
      } catch (error) {
        if (!abort.signal.aborted) {
          if (error instanceof UpstreamError) emit({ t: 'error', code: error.code, message: error.message });
          else {
            console.error('[leemo] Groq turn failed', error);
            emit({ t: 'error', code: 'network', message: 'The AI service could not be reached' });
          }
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
