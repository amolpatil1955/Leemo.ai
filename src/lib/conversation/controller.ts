import { LIMITS, MIC_FRAME_MS, type ProviderId } from '@/lib/config';
import { AppError } from '@/lib/errors';
import { EchoGuard } from '@/lib/audio/echo-guard';
import { getAudioEngine, type AudioEngine, type MicFrame } from '@/lib/audio/audio-engine';
import { VoiceActivityDetector } from '@/lib/audio/vad';
import { characterSignals, triggerReaction } from '@/lib/character/signals';
import { DemoEchoProvider } from '@/lib/providers/demo-echo';
import { GeminiLiveProvider } from '@/lib/providers/gemini-live';
import { GroqPipelineProvider } from '@/lib/providers/groq-pipeline';
import type { ProviderEvents, RealtimeProvider } from '@/lib/providers/types';
import { useAppStore, type Caption, type ConversationState } from '@/store/app-store';

export type ProviderFactory = (id: ProviderId, events: ProviderEvents) => RealtimeProvider;

export const defaultProviderFactory: ProviderFactory = (id, events) => {
  if (id === 'gemini') return new GeminiLiveProvider(events);
  if (id === 'groq') return new GroqPipelineProvider(events);
  return new DemoEchoProvider(events);
};

const SILENCE = new Int16Array(Math.round((16_000 * MIC_FRAME_MS) / 1000));
const THINKING_TIMEOUT_MS = 12_000;

/**
 * Orchestrates one conversation: audio engine <-> provider <-> UI state.
 * State is derived from real signals only (socket status, playback edges,
 * VAD), never simulated.
 */
export class ConversationController {
  private provider: RealtimeProvider | null = null;
  private generation = 0;
  private readonly echoGuard = new EchoGuard();
  private readonly vad = new VoiceActivityDetector({ endMs: 640 });
  private replyStreaming = false;
  private userSpoke = false;
  private lastUserSpeechAt = 0;
  private sessionTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setInterval> | null = null;
  private thinkingTimer: ReturnType<typeof setTimeout> | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeVolume: (() => void) | null = null;
  private captionSeq = 0;
  /** When the user's turn ended (for response-latency measurement). */
  private turnEndedAt: number | null = null;

  constructor(
    private readonly engine: AudioEngine = getAudioEngine(),
    private readonly factory: ProviderFactory = defaultProviderFactory,
  ) {}

  get active(): boolean {
    return this.provider !== null;
  }

  private get store() {
    return useAppStore.getState();
  }

  private setState(state: ConversationState): void {
    characterSignals.state = state;
    if (this.store.conversation !== state) this.store.setConversation(state);
  }

  /** Starts a conversation. Must be called from a user gesture. */
  async start(): Promise<void> {
    if (this.provider) return;
    const gen = ++this.generation;
    const { settings } = this.store;
    const providerId = settings.provider;
    this.store.setError(null);
    this.store.setCaption(null);
    this.setState('connecting');
    this.store.setConnection('connecting');

    if (typeof navigator !== 'undefined' && navigator.onLine === false && providerId !== 'demo') {
      return this.fail(new AppError('offline'), gen);
    }
    const info = this.store.providers;
    if (providerId !== 'demo' && info && !info[providerId].available) {
      return this.fail(new AppError('provider-unconfigured'), gen);
    }

    const provider = this.factory(providerId, this.providerEvents(gen));
    this.provider = provider;
    try {
      this.engine.setEvents({
        onFrame: (frame) => this.onFrame(frame, gen),
        onPlaybackStart: () => this.onPlaybackStart(gen),
        onPlaybackEnd: (flushed) => this.onPlaybackEnd(flushed, gen),
        onDeviceLost: () => this.fail(new AppError('mic-lost'), gen),
      });
      await this.engine.start({ deviceId: settings.inputDeviceId });
      if (gen !== this.generation) return;
      this.engine.setVolume(settings.volume, settings.muted);
      this.unsubscribeVolume = useAppStore.subscribe((s, prev) => {
        if (s.settings.volume !== prev.settings.volume || s.settings.muted !== prev.settings.muted) {
          this.engine.setVolume(s.settings.volume, s.settings.muted);
        }
      });
      this.engine.setCaptureEnabled(!this.store.micMuted);
      provider.setInputActive(!this.store.micMuted);
      await provider.connect({
        geminiVoice: settings.geminiVoice,
        orpheusVoice: settings.orpheusVoice,
        ttsEngine: settings.ttsEngine,
        language: settings.language,
      });
      if (gen !== this.generation) return;
      this.startTimers(gen);
      triggerReaction('hello');
    } catch (error) {
      if (gen !== this.generation) return;
      if ((error as Error).name === 'AbortError') return;
      this.fail(error instanceof AppError ? error : new AppError('network', undefined, { cause: error }), gen);
    }
  }

  /** Ends the conversation and releases the microphone. */
  async stop(error: AppError | null = null): Promise<void> {
    this.generation++;
    const provider = this.provider;
    this.provider = null;
    this.clearTimers();
    this.unsubscribeVolume?.();
    this.unsubscribeVolume = null;
    provider?.disconnect();
    this.engine.setEvents({});
    await this.engine.stop();
    this.replyStreaming = false;
    this.vad.reset();
    this.echoGuard.reset();
    characterSignals.userLevel = 0;
    characterSignals.userSpeaking = false;
    this.store.setConnection(error ? 'error' : 'idle');
    this.store.setSession(null, null);
    this.turnEndedAt = null;
    this.store.setError(error);
    this.setState(error ? 'disconnected' : 'idle');
  }

  toggleMute(): void {
    const muted = !this.store.micMuted;
    this.store.setMicMuted(muted);
    this.engine.setCaptureEnabled(!muted);
    this.provider?.setInputActive(!muted);
    if (muted) {
      characterSignals.userLevel = 0;
      characterSignals.userSpeaking = false;
    }
  }

  private fail(error: AppError, gen: number): void {
    if (gen !== this.generation) return;
    void this.stop(error);
  }

  private providerEvents(gen: number): ProviderEvents {
    const live = () => gen === this.generation;
    return {
      status: (status, detail) => {
        if (!live()) return;
        if (status === 'connecting') {
          this.store.setConnection('connecting');
          this.setState('connecting');
        } else if (status === 'ready') {
          this.store.setConnection('connected');
          if (!this.engine.playing) this.setState('listening');
        } else if (status === 'reconnecting') {
          this.store.setConnection('reconnecting', detail?.attempt ?? 1);
          this.engine.flush();
          this.setState('connecting');
        }
      },
      audio: (pcm, rate) => {
        if (!live()) return;
        this.replyStreaming = true;
        this.clearThinking();
        this.engine.enqueue(pcm, rate);
      },
      audioEnd: () => {
        if (!live()) return;
        this.replyStreaming = false;
        this.engine.endOfStream();
        if (!this.engine.playing && this.store.conversation === 'thinking') this.setState('listening');
      },
      interrupted: () => {
        if (!live()) return;
        this.turnEndedAt = null;
        this.replyStreaming = false;
        this.engine.flush();
        this.clearThinking();
        this.setState('listening');
      },
      userSpeech: (active) => {
        if (!live()) return;
        if (active) this.lastUserSpeechAt = Date.now();
      },
      thinking: () => {
        if (!live()) return;
        this.enterThinking();
      },
      transcript: (role, text, final) => {
        if (!live() || !this.store.settings.captions) return;
        this.updateCaption(role, text, final);
      },
      notice: (message) => {
        if (!live()) return;
        this.showNotice(message);
      },
      error: (error) => this.fail(error, gen),
    };
  }

  private onFrame(frame: MicFrame, gen: number): void {
    if (gen !== this.generation || !this.provider) return;
    const playing = this.engine.playing;
    const pass = !this.store.settings.echoGuard || this.echoGuard.process(frame.level, this.engine.outputLevel(), playing, MIC_FRAME_MS);
    const level = pass ? frame.level : 0;
    const pcm = pass ? frame.pcm : SILENCE.length === frame.pcm.length ? SILENCE : new Int16Array(frame.pcm.length);

    characterSignals.userLevel += (Math.min(1, level * 6) - characterSignals.userLevel) * 0.5;

    // Local VAD drives the "user is talking" / "thinking" UI for every provider.
    const event = this.vad.process(level, MIC_FRAME_MS);
    if (event === 'start') {
      characterSignals.userSpeaking = true;
      this.userSpoke = true;
      this.lastUserSpeechAt = Date.now();
    } else if (event === 'end') {
      characterSignals.userSpeaking = false;
      if (this.userSpoke && !this.engine.playing && this.store.conversation === 'listening' && this.provider.id === 'gemini') {
        this.enterThinking();
      }
      this.userSpoke = false;
    }
    if (characterSignals.userSpeaking) this.lastUserSpeechAt = Date.now();

    this.provider.sendAudio(pcm, level);
  }

  private onPlaybackStart(gen: number): void {
    if (gen !== this.generation) return;
    if (this.turnEndedAt !== null) {
      this.store.setLastLatency(Date.now() - this.turnEndedAt);
      this.turnEndedAt = null;
    }
    this.clearThinking();
    this.setState('speaking');
  }

  private onPlaybackEnd(flushed: boolean, gen: number): void {
    if (gen !== this.generation || !this.provider) return;
    // More audio may still be streaming in after a buffer underrun.
    if (!flushed && this.replyStreaming) return;
    this.provider.playbackEnded();
    if (this.store.conversation === 'speaking') this.setState('listening');
  }

  private enterThinking(): void {
    this.turnEndedAt ??= Date.now();
    this.setState('thinking');
    this.clearThinking();
    this.thinkingTimer = setTimeout(() => {
      if (this.store.conversation === 'thinking') this.setState('listening');
    }, THINKING_TIMEOUT_MS);
  }

  private clearThinking(): void {
    if (this.thinkingTimer) clearTimeout(this.thinkingTimer);
    this.thinkingTimer = null;
  }

  private updateCaption(role: Caption['role'], text: string, final: boolean): void {
    const current = this.store.caption;
    const now = Date.now();
    if (final) {
      const full = text.trim() || (current?.role === role ? current.text : '');
      if (full) {
        const id = current && current.role === role && !current.final ? current.id : ++this.captionSeq;
        this.store.setCaption({ id, role, text: full, final: true, at: now });
      }
      return;
    }
    if (!text) return;
    if (!current || current.role !== role || current.final) {
      this.store.setCaption({ id: ++this.captionSeq, role, text: text.trimStart(), final: false, at: now });
    } else {
      this.store.setCaption({ ...current, text: (current.text + text).slice(-4000), at: now });
    }
  }

  private showNotice(message: string): void {
    this.store.setNotice(message);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.store.setNotice(null), 4_000);
  }

  private startTimers(gen: number): void {
    const maxSeconds = this.store.providers?.maxSessionSeconds ?? 15 * 60;
    const endsAt = Date.now() + maxSeconds * 1000;
    this.store.setSession(Date.now(), endsAt);
    this.sessionTimer = setTimeout(() => this.fail(new AppError('session-limit'), gen), maxSeconds * 1000);
    this.lastUserSpeechAt = Date.now();
    this.idleTimer = setInterval(() => {
      const quietFor = Date.now() - this.lastUserSpeechAt;
      if (quietFor > LIMITS.idleTimeoutSeconds * 1000 && !this.engine.playing && !this.store.micMuted) {
        this.fail(new AppError('idle-timeout'), gen);
      }
    }, 5_000);
  }

  private clearTimers(): void {
    if (this.sessionTimer) clearTimeout(this.sessionTimer);
    if (this.idleTimer) clearInterval(this.idleTimer);
    this.clearThinking();
    this.sessionTimer = null;
    this.idleTimer = null;
  }
}

let controller: ConversationController | null = null;

export function getConversationController(): ConversationController {
  controller ??= new ConversationController();
  return controller;
}
