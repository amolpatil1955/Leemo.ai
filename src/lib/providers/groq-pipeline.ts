import { LIMITS, MIC_SAMPLE_RATE } from '@/lib/config';
import { AppError, type ErrorCode } from '@/lib/errors';
import type { ChatMessage, GroqSessionResponse, TurnEvent } from '@/lib/protocol';
import { base64ToInt16 } from '@/lib/audio/pcm';
import { UtteranceRecorder } from '@/lib/audio/utterance-recorder';
import { encodeWav } from '@/lib/audio/wav';
import { readNdjson } from '@/lib/text/streams';
import { apiError, requestSession } from './session-api';
import type { ConnectOptions, ProviderEvents, RealtimeProvider } from './types';

type Fetch = typeof fetch;

/**
 * Groq pipeline: local VAD -> utterance WAV -> /api/groq/turn (Whisper STT,
 * GPT-OSS, sentence-level TTS) streamed back as NDJSON audio.
 *
 * Barge-in: if the user starts speaking while Leemo is thinking or talking,
 * the in-flight turn is aborted and playback is flushed immediately.
 * Context: the last turns are kept in memory only and sent with each request.
 */
export class GroqPipelineProvider implements RealtimeProvider {
  readonly id = 'groq' as const;
  private session: GroqSessionResponse | null = null;
  private options: ConnectOptions | null = null;
  private readonly recorder = new UtteranceRecorder({ maxSeconds: LIMITS.maxUtteranceSeconds - 2 });
  private history: ChatMessage[] = [];
  private turn: AbortController | null = null;
  private replyText = '';
  private spokenAny = false;
  private closed = false;
  private inputActive = true;
  private readonly abort = new AbortController();

  constructor(
    private readonly events: ProviderEvents,
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
  ) {}

  async connect(options: ConnectOptions): Promise<void> {
    this.options = options;
    this.events.status('connecting');
    await this.ensureSession(true);
    this.events.status('ready');
  }

  private async ensureSession(force = false): Promise<GroqSessionResponse> {
    if (!force && this.session && this.session.expiresAt - Date.now() > 20_000) return this.session;
    this.session = await requestSession<GroqSessionResponse>({ provider: 'groq' }, this.abort.signal);
    return this.session;
  }

  sendAudio(pcm: Int16Array, level: number): void {
    if (this.closed || !this.inputActive) return;
    const event = this.recorder.push(pcm, level);
    if (!event) return;
    if (event.type === 'start') {
      this.events.userSpeech(true);
      if (this.turn) this.bargeIn();
    } else if (event.type === 'discard') {
      this.events.userSpeech(false);
    } else {
      this.events.userSpeech(false);
      void this.runTurn(event.pcm);
    }
  }

  /** User interrupted: cancel the request and silence Leemo. */
  private bargeIn(): void {
    const partial = this.replyText.trim();
    this.turn?.abort();
    this.turn = null;
    this.events.interrupted();
    if (partial && this.spokenAny) this.remember('assistant', `${partial} …`);
  }

  private remember(role: ChatMessage['role'], content: string): void {
    this.history.push({ role, content: content.slice(0, LIMITS.maxHistoryChars) });
    if (this.history.length > LIMITS.maxHistoryMessages) this.history = this.history.slice(-LIMITS.maxHistoryMessages);
  }

  private async runTurn(pcm: Int16Array, retried = false): Promise<void> {
    const controller = new AbortController();
    this.turn?.abort();
    this.turn = controller;
    this.replyText = '';
    this.spokenAny = false;
    this.events.thinking();

    try {
      const session = await this.ensureSession();
      const form = new FormData();
      form.append('audio', new Blob([encodeWav(pcm, MIC_SAMPLE_RATE)], { type: 'audio/wav' }), 'speech.wav');
      form.append('history', JSON.stringify(this.history));
      form.append('language', this.options!.language);
      form.append('tts', this.options!.ttsEngine);
      form.append('voice', this.options!.orpheusVoice);
      form.append('geminiVoice', this.options!.geminiVoice);

      const response = await this.fetchImpl('/api/groq/turn', {
        method: 'POST',
        body: form,
        headers: { 'x-leemo-session': session.sessionToken },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (response.status === 401 && !retried) {
        this.session = null;
        this.turn = null;
        return this.runTurn(pcm, true);
      }
      if (!response.ok || !response.body) throw await apiError(response);

      let userText = '';
      for await (const event of readNdjson<TurnEvent>(response.body)) {
        if (controller.signal.aborted) return;
        switch (event.t) {
          case 'transcript':
            userText = event.text;
            this.events.transcript('user', event.text, true);
            break;
          case 'empty':
            break;
          case 'text':
            this.replyText += event.delta;
            this.events.transcript('assistant', event.delta, false);
            break;
          case 'audio':
            this.spokenAny = true;
            this.events.audio(base64ToInt16(event.data), event.rate);
            break;
          case 'notice':
            this.events.notice(event.message);
            break;
          case 'done':
            if (userText) this.remember('user', userText);
            if (event.text) this.remember('assistant', event.text);
            this.events.transcript('assistant', event.text, true);
            break;
          case 'error':
            throw new AppError(event.code as ErrorCode, undefined, { detail: event.message });
        }
      }
      this.events.audioEnd();
    } catch (error) {
      if (controller.signal.aborted || (error as Error).name === 'AbortError') return;
      const appError =
        error instanceof AppError
          ? error
          : new AppError(navigator.onLine === false ? 'offline' : 'network', undefined, { cause: error });
      // Transient problems only skip this turn; quota/auth/limits end the session.
      if (['network', 'upstream', 'rate-limited', 'bad-request'].includes(appError.code)) {
        this.events.notice(appError.code === 'rate-limited' ? 'Too many requests — give Leemo a second.' : 'Leemo missed that one. Try again?');
        this.events.audioEnd();
      } else {
        this.events.error(appError);
      }
    } finally {
      if (this.turn === controller) this.turn = null;
    }
  }

  setInputActive(active: boolean): void {
    this.inputActive = active;
    if (!active) {
      this.recorder.reset();
      this.events.userSpeech(false);
    }
  }

  playbackEnded(): void {
    /* listening continues automatically; nothing to do */
  }

  disconnect(): void {
    this.closed = true;
    this.turn?.abort();
    this.turn = null;
    this.abort.abort();
    this.recorder.reset();
    this.history = [];
    this.events.status('closed');
  }
}
