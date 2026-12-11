import { MIC_SAMPLE_RATE } from '@/lib/config';
import { AppError } from '@/lib/errors';
import type { GeminiSessionResponse } from '@/lib/protocol';
import { base64ToInt16, int16ToBase64, rateFromMime } from '@/lib/audio/pcm';
import { MAX_RECONNECT_ATTEMPTS, backoffDelay, wait } from './backoff';
import { requestSession } from './session-api';
import type { ConnectOptions, ProviderEvents, RealtimeProvider } from './types';

type WebSocketCtor = new (url: string) => WebSocket;

interface ServerMessage {
  setupComplete?: object;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string }; text?: string }> };
    interrupted?: boolean;
    turnComplete?: boolean;
    generationComplete?: boolean;
    inputTranscription?: { text?: string; finished?: boolean };
    outputTranscription?: { text?: string; finished?: boolean };
  };
  goAway?: { timeLeft?: string };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  error?: { message?: string };
}

/** Close codes/reasons that mean "do not retry with the same credentials". */
function classifyClose(code: number, reason: string): AppError | null {
  if (/quota|exhausted|billing/i.test(reason)) return new AppError('quota', undefined, { detail: reason });
  if (code === 1008 || /api key|auth token|permission|unauthori[sz]ed/i.test(reason)) {
    return new AppError('auth', undefined, { detail: reason });
  }
  if (code === 1007 && /invalid|unknown name|unsupported/i.test(reason) && !/token/i.test(reason)) {
    return new AppError('bad-request', undefined, { detail: reason });
  }
  return null;
}

/**
 * Gemini Live (native speech-to-speech) over a raw browser WebSocket.
 *
 * - Authenticates with a single-use ephemeral token from /api/session.
 * - Streams 16 kHz PCM16 mic audio; receives 24 kHz PCM16 model audio.
 * - Server VAD + `interrupted` give natural barge-in.
 * - Survives connection resets: session resumption handles, GoAway and
 *   exponential-backoff reconnects (fresh token when needed).
 */
export class GeminiLiveProvider implements RealtimeProvider {
  readonly id = 'gemini' as const;
  private ws: WebSocket | null = null;
  private session: GeminiSessionResponse | null = null;
  private options: ConnectOptions | null = null;
  private resumeHandle: string | null = null;
  private ready = false;
  private closedByUser = false;
  private attempt = 0;
  private reconnecting = false;
  private readonly abort = new AbortController();
  private userSpeaking = false;
  private userSpeechTimer: ReturnType<typeof setTimeout> | null = null;
  private generating = false;
  private goAwayTimer: ReturnType<typeof setTimeout> | null = null;
  private inputActive = true;
  /** Mic audio captured before the socket is ready (so the first words are not lost). */
  private pending: Int16Array[] = [];

  constructor(
    private readonly events: ProviderEvents,
    private readonly WS: WebSocketCtor = WebSocket,
  ) {}

  async connect(options: ConnectOptions): Promise<void> {
    this.options = options;
    this.events.status('connecting');
    await this.openSocket(true);
  }

  private async freshSession(): Promise<GeminiSessionResponse> {
    const session = await requestSession<GeminiSessionResponse>(
      { provider: 'gemini', voice: this.options!.geminiVoice, language: this.options!.language },
      this.abort.signal,
    );
    this.session = session;
    return session;
  }

  private tokenUsable(): boolean {
    return !!this.session && this.session.expiresAt - Date.now() > 30_000;
  }

  /** Opens the socket and resolves once `setupComplete` arrives. */
  private openSocket(first: boolean): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const run = async () => {
        // A token can only *start* one session, but resumption may reuse it.
        const session = first || !this.resumeHandle || !this.tokenUsable() ? await this.freshSession() : this.session!;
        if (this.closedByUser) return resolve();
        const ws = new this.WS(`${session.wsUrl}?access_token=${session.token}`);
        ws.binaryType = 'arraybuffer';
        this.ws = ws;
        let settled = false;

        ws.onopen = () => {
          const setup: Record<string, unknown> = { ...session.setup };
          if (this.resumeHandle) setup.sessionResumption = { handle: this.resumeHandle };
          else setup.sessionResumption = {};
          ws.send(JSON.stringify({ setup }));
        };
        ws.onmessage = (event) => {
          const message = this.decode(event.data);
          if (!message) return;
          if (message.setupComplete && !settled) {
            settled = true;
            this.ready = true;
            this.attempt = 0;
            this.events.status('ready');
            this.flushPending();
            resolve();
          }
          this.handle(message);
        };
        ws.onerror = () => {
          /* details arrive with the close event */
        };
        ws.onclose = (event) => {
          if (this.ws === ws) {
            this.ws = null;
            this.ready = false;
          }
          if (this.closedByUser) return settled ? undefined : resolve();
          const fatal = classifyClose(event.code, event.reason || '');
          if (!settled) {
            settled = true;
            reject(fatal ?? new AppError('network', undefined, { detail: `${event.code} ${event.reason}` }));
            return;
          }
          if (fatal) {
            this.events.error(fatal);
            return;
          }
          void this.reconnect();
        };
      };
      run().catch(reject);
    });
  }

  private decode(data: unknown): ServerMessage | null {
    try {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer);
      return JSON.parse(text) as ServerMessage;
    } catch {
      return null;
    }
  }

  private handle(message: ServerMessage): void {
    const content = message.serverContent;
    if (content) {
      // A single event can carry audio, transcripts and flags together: handle every part.
      if (content.interrupted) {
        this.generating = false;
        this.events.interrupted();
      }
      if (content.inputTranscription?.text) {
        this.markUserSpeech();
        this.events.transcript('user', content.inputTranscription.text, !!content.inputTranscription.finished);
      }
      for (const part of content.modelTurn?.parts ?? []) {
        const data = part.inlineData?.data;
        if (data && (part.inlineData?.mimeType ?? 'audio/pcm').startsWith('audio/')) {
          this.generating = true;
          this.events.audio(base64ToInt16(data), rateFromMime(part.inlineData?.mimeType, 24_000));
        }
      }
      if (content.outputTranscription?.text) {
        this.events.transcript('assistant', content.outputTranscription.text, false);
      }
      if (content.generationComplete) {
        this.generating = false;
        this.events.audioEnd();
      }
      if (content.turnComplete) {
        this.generating = false;
        this.events.transcript('assistant', '', true);
      }
    }
    if (message.sessionResumptionUpdate?.resumable && message.sessionResumptionUpdate.newHandle) {
      this.resumeHandle = message.sessionResumptionUpdate.newHandle;
    }
    if (message.goAway) this.scheduleGoAway(message.goAway.timeLeft);
  }

  /** The server is about to drop this connection: resume on a new one at a quiet moment. */
  private scheduleGoAway(timeLeft?: string): void {
    if (this.goAwayTimer) return;
    const seconds = Number.parseFloat(timeLeft ?? '') || 30;
    const deadline = Date.now() + Math.max(1, seconds - 3) * 1000;
    const check = () => {
      this.goAwayTimer = null;
      if (this.closedByUser) return;
      if ((this.generating || this.userSpeaking) && Date.now() < deadline) {
        this.goAwayTimer = setTimeout(check, 500);
        return;
      }
      const old = this.ws;
      this.ws = null;
      this.ready = false;
      if (old) {
        old.onclose = null;
        old.close(1000, 'go-away');
      }
      void this.reconnect();
    };
    this.goAwayTimer = setTimeout(check, 200);
  }

  private async reconnect(): Promise<void> {
    if (this.reconnecting || this.closedByUser) return;
    this.reconnecting = true;
    try {
      while (!this.closedByUser) {
        this.attempt++;
        if (this.attempt > MAX_RECONNECT_ATTEMPTS) {
          this.events.error(new AppError('network'));
          return;
        }
        this.events.status('reconnecting', { attempt: this.attempt });
        try {
          if (navigator.onLine === false) await this.waitOnline();
          await wait(backoffDelay(this.attempt), this.abort.signal);
          await this.openSocket(false);
          return;
        } catch (error) {
          if ((error as Error).name === 'AbortError') return;
          if (error instanceof AppError && error.code !== 'network' && error.code !== 'offline') {
            this.events.error(error);
            return;
          }
        }
      }
    } finally {
      this.reconnecting = false;
    }
  }

  private waitOnline(): Promise<void> {
    return new Promise((resolve) => window.addEventListener('online', () => resolve(), { once: true }));
  }

  private markUserSpeech(): void {
    if (!this.userSpeaking) {
      this.userSpeaking = true;
      this.events.userSpeech(true);
    }
    if (this.userSpeechTimer) clearTimeout(this.userSpeechTimer);
    this.userSpeechTimer = setTimeout(() => {
      this.userSpeaking = false;
      this.events.userSpeech(false);
    }, 900);
  }

  sendAudio(pcm: Int16Array): void {
    if (!this.inputActive) return;
    if (!this.ready || this.ws?.readyState !== 1) {
      // Keep up to ~4 s while connecting / reconnecting.
      this.pending.push(pcm);
      if (this.pending.length > 125) this.pending.shift();
      return;
    }
    this.sendFrame(pcm);
  }

  private sendFrame(pcm: Int16Array): void {
    this.ws?.send(
      JSON.stringify({ realtimeInput: { audio: { data: int16ToBase64(pcm), mimeType: `audio/pcm;rate=${MIC_SAMPLE_RATE}` } } }),
    );
  }

  private flushPending(): void {
    const frames = this.pending;
    this.pending = [];
    for (const frame of frames) this.sendFrame(frame);
  }

  setInputActive(active: boolean): void {
    if (this.inputActive === active) return;
    this.inputActive = active;
    if (!active) this.pending = [];
    // Muting: tell the server the stream paused so it finalises the current turn.
    if (!active && this.ready && this.ws?.readyState === 1) {
      this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    }
  }

  playbackEnded(): void {
    /* Gemini handles turn-taking server-side. */
  }

  disconnect(): void {
    this.closedByUser = true;
    this.abort.abort();
    if (this.goAwayTimer) clearTimeout(this.goAwayTimer);
    if (this.userSpeechTimer) clearTimeout(this.userSpeechTimer);
    const ws = this.ws;
    this.ws = null;
    this.ready = false;
    if (ws && ws.readyState <= 1) ws.close(1000, 'bye');
    this.events.status('closed');
  }
}
