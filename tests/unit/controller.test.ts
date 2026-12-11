import { beforeEach, describe, expect, it, vi } from 'vitest';

// The store persists preferences to localStorage; give Node an in-memory one.
const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});

const { ConversationController } = await import('@/lib/conversation/controller');
const { useAppStore, DEFAULT_SETTINGS } = await import('@/store/app-store');
const { characterSignals } = await import('@/lib/character/signals');
const { AppError } = await import('@/lib/errors');
import type { AudioEngine, AudioEngineEvents } from '@/lib/audio/audio-engine';
import type { ProviderEvents, RealtimeProvider } from '@/lib/providers/types';
import type { ProviderId } from '@/lib/config';

class FakeEngine {
  events: AudioEngineEvents = {};
  playing = false;
  outLevel = 0;
  started = 0;
  stopped = 0;
  enqueued: Array<[Int16Array, number]> = [];
  flushed = 0;
  drained = 0;
  capture: boolean[] = [];
  startError: unknown = null;
  sampleRate = 48000;
  setEvents(e: AudioEngineEvents) {
    this.events = e;
  }
  async start() {
    this.started++;
    if (this.startError) throw this.startError;
  }
  async stop() {
    this.stopped++;
    this.playing = false;
  }
  setVolume() {}
  setCaptureEnabled(v: boolean) {
    this.capture.push(v);
  }
  enqueue(pcm: Int16Array, rate: number) {
    this.enqueued.push([pcm, rate]);
  }
  endOfStream() {
    this.drained++;
  }
  flush() {
    this.flushed++;
  }
  outputLevel() {
    return this.outLevel;
  }
  // helpers
  frame(level: number, value = 1000) {
    this.events.onFrame?.({ pcm: new Int16Array(512).fill(value), level });
  }
  playbackStart() {
    this.playing = true;
    this.events.onPlaybackStart?.();
  }
  playbackEnd(flushed = false) {
    this.playing = false;
    this.events.onPlaybackEnd?.(flushed);
  }
}

class FakeProvider implements RealtimeProvider {
  sent: Int16Array[] = [];
  connected = 0;
  disconnected = 0;
  inputActive: boolean[] = [];
  playbackEnds = 0;
  constructor(
    readonly id: ProviderId,
    readonly events: ProviderEvents,
    private readonly fail: unknown = null,
  ) {}
  async connect() {
    this.connected++;
    this.events.status('connecting');
    if (this.fail) throw this.fail;
    this.events.status('ready');
  }
  sendAudio(pcm: Int16Array) {
    this.sent.push(pcm);
  }
  setInputActive(active: boolean) {
    this.inputActive.push(active);
  }
  playbackEnded() {
    this.playbackEnds++;
  }
  disconnect() {
    this.disconnected++;
  }
}

function setup(options: { provider?: ProviderId; failConnect?: unknown } = {}) {
  const engine = new FakeEngine();
  const providers: FakeProvider[] = [];
  const factory = vi.fn((id: ProviderId, events: ProviderEvents) => {
    const p = new FakeProvider(id, events, options.failConnect ?? null);
    providers.push(p);
    return p;
  });
  useAppStore.setState({
    settings: { ...DEFAULT_SETTINGS, provider: options.provider ?? 'gemini', privacyAccepted: true },
    providers: {
      gemini: { available: true, model: 'gemini-3.8-live' },
      groq: { available: true, chatModel: 'x', sttModel: 'y', ttsEngines: ['gemini', 'groq'] },
      defaultProvider: 'gemini',
      maxSessionSeconds: 600,
    },
    conversation: 'idle',
    connection: 'idle',
    error: null,
    caption: null,
    micMuted: false,
  });
  const controller = new ConversationController(engine as unknown as AudioEngine, factory);
  return { engine, providers, factory, controller, state: () => useAppStore.getState() };
}

beforeEach(() => {
  characterSignals.reaction = null;
});

describe('conversation controller', () => {
  it('starts: opens the mic, connects the provider and starts listening', async () => {
    const { engine, providers, controller, state } = setup();
    await controller.start();
    expect(engine.started).toBe(1);
    expect(providers[0].connected).toBe(1);
    expect(state().conversation).toBe('listening');
    expect(state().connection).toBe('connected');
    expect(characterSignals.state).toBe('listening');
    expect(characterSignals.reaction?.kind).toBe('hello');
    expect(state().sessionEndsAt).toBeGreaterThan(Date.now());
    await controller.stop();
  });

  it('streams mic frames to the provider', async () => {
    const { engine, providers, controller } = setup();
    await controller.start();
    engine.frame(0.2);
    expect(providers[0].sent).toHaveLength(1);
    expect(providers[0].sent[0][0]).toBe(1000);
    await controller.stop();
  });

  it('echo guard sends silence instead of speaker bleed while Leemo talks', async () => {
    const { engine, providers, controller } = setup();
    await controller.start();
    engine.playbackStart();
    engine.outLevel = 0.3;
    engine.frame(0.02);
    expect(providers[0].sent[0].every((v) => v === 0)).toBe(true);
    useAppStore.getState().updateSettings({ echoGuard: false });
    engine.frame(0.02);
    expect(providers[0].sent[1][0]).toBe(1000);
    await controller.stop();
  });

  it('tracks speaking from real playback edges, not from network events', async () => {
    const { engine, providers, controller, state } = setup();
    await controller.start();
    const events = providers[0].events;
    events.audio(new Int16Array(100), 24000);
    expect(engine.enqueued).toHaveLength(1);
    expect(state().conversation).toBe('listening'); // nothing audible yet
    engine.playbackStart();
    expect(state().conversation).toBe('speaking');
    engine.playbackEnd(false); // buffer underrun mid-reply: still speaking
    expect(state().conversation).toBe('speaking');
    events.audioEnd();
    expect(engine.drained).toBe(1);
    engine.playbackStart();
    engine.playbackEnd(false);
    expect(state().conversation).toBe('listening');
    expect(providers[0].playbackEnds).toBe(1);
    await controller.stop();
  });

  it('interruptions flush playback immediately', async () => {
    const { engine, providers, controller, state } = setup();
    await controller.start();
    providers[0].events.audio(new Int16Array(100), 24000);
    engine.playbackStart();
    providers[0].events.interrupted();
    expect(engine.flushed).toBe(1);
    expect(state().conversation).toBe('listening');
    await controller.stop();
  });

  it('shows Thinking after the user stops talking (Gemini)', async () => {
    const { engine, controller, state } = setup();
    await controller.start();
    for (let i = 0; i < 10; i++) engine.frame(0.2);
    expect(characterSignals.userSpeaking).toBe(true);
    for (let i = 0; i < 25; i++) engine.frame(0.001);
    expect(state().conversation).toBe('thinking');
    engine.playbackStart();
    expect(state().conversation).toBe('speaking');
    await controller.stop();
  });

  it('uses the selected provider (provider switching)', async () => {
    const { factory, controller } = setup({ provider: 'groq' });
    await controller.start();
    expect(factory.mock.calls[0][0]).toBe('groq');
    await controller.stop();
  });

  it('refuses unconfigured providers without touching the mic', async () => {
    const { engine, controller, state } = setup();
    useAppStore.setState({ providers: { ...useAppStore.getState().providers!, gemini: { available: false, model: 'm' } } });
    await controller.start();
    expect(engine.started).toBe(0);
    expect(state().error?.code).toBe('provider-unconfigured');
    expect(state().conversation).toBe('disconnected');
  });

  it('mic permission errors end in a clear error state and release everything', async () => {
    const { engine, providers, controller, state } = setup();
    engine.startError = new AppError('mic-denied');
    await controller.start();
    expect(state().error?.code).toBe('mic-denied');
    expect(state().conversation).toBe('disconnected');
    expect(providers[0].disconnected).toBe(1);
    expect(engine.stopped).toBeGreaterThan(0);
  });

  it('provider connection failures are reported', async () => {
    const { controller, state, engine } = setup({ failConnect: new AppError('rate-limited', undefined, { retryAfterSeconds: 30 }) });
    await controller.start();
    expect(state().error?.code).toBe('rate-limited');
    expect(engine.stopped).toBeGreaterThan(0);
  });

  it('fatal provider errors disconnect and release the microphone', async () => {
    const { engine, providers, controller, state } = setup();
    await controller.start();
    providers[0].events.error(new AppError('quota'));
    await vi.waitFor(() => expect(state().conversation).toBe('disconnected'));
    expect(engine.stopped).toBeGreaterThan(0);
    expect(state().error?.code).toBe('quota');
  });

  it('a lost microphone ends the session', async () => {
    const { engine, controller, state } = setup();
    await controller.start();
    engine.events.onDeviceLost?.();
    await vi.waitFor(() => expect(state().error?.code).toBe('mic-lost'));
  });

  it('mute pauses capture and provider input', async () => {
    const { engine, providers, controller, state } = setup();
    await controller.start();
    controller.toggleMute();
    expect(state().micMuted).toBe(true);
    expect(engine.capture.at(-1)).toBe(false);
    expect(providers[0].inputActive.at(-1)).toBe(false);
    controller.toggleMute();
    expect(providers[0].inputActive.at(-1)).toBe(true);
    await controller.stop();
  });

  it('builds captions from streamed transcripts', async () => {
    const { providers, controller, state } = setup();
    await controller.start();
    const e = providers[0].events;
    e.transcript('user', 'Kya ', false);
    e.transcript('user', 'haal hai?', false);
    expect(state().caption).toMatchObject({ role: 'user', text: 'Kya haal hai?' });
    const userId = state().caption!.id;
    e.transcript('assistant', 'Sab ', false);
    e.transcript('assistant', 'badhiya!', false);
    e.transcript('assistant', '', true);
    expect(state().caption).toMatchObject({ role: 'assistant', text: 'Sab badhiya!', final: true });
    expect(state().caption!.id).toBe(userId + 1);
    await controller.stop();
  });

  it('keeps a transcript across turns (memory only) and measures response latency', async () => {
    const { engine, providers, controller, state } = setup();
    useAppStore.getState().clearTranscript();
    await controller.start();
    const e = providers[0].events;
    e.transcript('user', 'Hello', true);
    e.thinking();
    e.transcript('assistant', 'Hi ', false);
    e.transcript('assistant', 'there!', false);
    e.audio(new Int16Array(10), 24000);
    engine.playbackStart();
    e.transcript('assistant', '', true);
    expect(state().transcript.map((t) => [t.role, t.text])).toEqual([
      ['user', 'Hello'],
      ['assistant', 'Hi there!'],
    ]);
    expect(state().lastLatencyMs).toBeGreaterThanOrEqual(0);
    expect(state().sessionStartedAt).not.toBeNull();
    await controller.stop();
    expect(state().transcript).toHaveLength(2); // survives the session end until cleared
    expect(state().sessionStartedAt).toBeNull();
  });

  it('stop returns to idle and ignores late events from the old session', async () => {
    const { engine, providers, controller, state } = setup();
    await controller.start();
    const old = providers[0].events;
    await controller.stop();
    expect(state().conversation).toBe('idle');
    expect(providers[0].disconnected).toBe(1);
    old.audio(new Int16Array(10), 24000);
    expect(engine.enqueued).toHaveLength(0);
  });
});
