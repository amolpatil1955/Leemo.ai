import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/lib/errors';
import { int16ToBase64 } from '@/lib/audio/pcm';
import { isWav, parseWav } from '@/lib/audio/wav';
import { DemoEchoProvider, ECHO_PITCH } from '@/lib/providers/demo-echo';
import { GeminiLiveProvider } from '@/lib/providers/gemini-live';
import { GroqPipelineProvider } from '@/lib/providers/groq-pipeline';
import type { ConnectOptions, ProviderEvents } from '@/lib/providers/types';
import { tone } from './helpers';

const OPTIONS: ConnectOptions = { geminiVoice: 'Puck', orpheusVoice: 'hannah', ttsEngine: 'auto', language: 'auto' };

function recorder() {
  const calls: Array<[string, ...unknown[]]> = [];
  const events = new Proxy({} as ProviderEvents, {
    get: (_t, name: string) => (...args: unknown[]) => calls.push([name, ...args]),
  });
  const of = (name: string) => calls.filter((c) => c[0] === name);
  return { events, calls, of };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (check: () => boolean, ms = 4000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await tick(5);
  }
};

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  binaryType = 'blob';
  sent: Array<Record<string, any>> = [];
  closed: { code?: number; reason?: string } | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
    }, 0);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number, reason?: string) {
    this.readyState = 3;
    this.closed = { code, reason };
  }
  /** Server -> client, as a binary frame like Google sends. */
  push(message: unknown) {
    this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(message)).buffer });
  }
  drop(code: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

function sessionResponse(token = 'auth_tokens/t1') {
  return Response.json({
    provider: 'gemini',
    token,
    model: 'gemini-3.8-live',
    wsUrl: 'wss://example.test/ws',
    setup: { model: 'models/gemini-3.8-live', generationConfig: { responseModalities: ['AUDIO'] } },
    expiresAt: Date.now() + 600_000,
    maxSessionSeconds: 600,
  });
}

beforeEach(() => {
  FakeWebSocket.instances = [];
});
afterEach(() => vi.unstubAllGlobals());

async function connectGemini() {
  const fetchMock = vi.fn(async () => sessionResponse());
  vi.stubGlobal('fetch', fetchMock);
  const rec = recorder();
  const provider = new GeminiLiveProvider(rec.events, FakeWebSocket as unknown as new (url: string) => WebSocket);
  const connecting = provider.connect(OPTIONS);
  await until(() => FakeWebSocket.instances[0]?.sent.length === 1);
  const ws = FakeWebSocket.instances[0];
  ws.push({ setupComplete: {} });
  await connecting;
  return { provider, ws, rec, fetchMock };
}

describe('Gemini Live provider', () => {
  it('connects with an ephemeral token and sends setup first', async () => {
    const { ws, rec, fetchMock } = await connectGemini();
    expect(ws.url).toBe('wss://example.test/ws?access_token=auth_tokens/t1');
    expect(ws.binaryType).toBe('arraybuffer');
    expect(ws.sent[0].setup.model).toBe('models/gemini-3.8-live');
    expect(ws.sent[0].setup.sessionResumption).toEqual({});
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toEqual({ provider: 'gemini', voice: 'Puck', language: 'auto' });
    expect(rec.of('status').map((c) => c[1])).toEqual(['connecting', 'ready']);
  });

  it('streams 16 kHz mic audio after setupComplete', async () => {
    const { provider, ws } = await connectGemini();
    provider.sendAudio(tone(200, 0.032));
    expect(ws.sent[1].realtimeInput.audio.mimeType).toBe('audio/pcm;rate=16000');
    expect(typeof ws.sent[1].realtimeInput.audio.data).toBe('string');
  });

  it('keeps the first words spoken while still connecting', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sessionResponse()));
    const provider = new GeminiLiveProvider(recorder().events, FakeWebSocket as unknown as new (url: string) => WebSocket);
    const connecting = provider.connect(OPTIONS);
    for (let i = 0; i < 5; i++) provider.sendAudio(tone(200, 0.032)); // user starts talking before the socket is ready
    await until(() => FakeWebSocket.instances[0]?.sent.length === 1);
    const ws = FakeWebSocket.instances[0];
    expect(ws.sent).toHaveLength(1); // only setup so far
    ws.push({ setupComplete: {} });
    await connecting;
    expect(ws.sent.filter((m) => m.realtimeInput?.audio)).toHaveLength(5);
  });

  it('plays every part of a combined server event (audio + transcript + flags)', async () => {
    const { ws, rec } = await connectGemini();
    const pcm = tone(300, 0.05, 24000);
    ws.push({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: int16ToBase64(pcm) } }] },
        outputTranscription: { text: 'Hi!' },
        generationComplete: true,
      },
    });
    const audio = rec.of('audio')[0];
    expect((audio[1] as Int16Array).length).toBe(pcm.length);
    expect(audio[2]).toBe(24000);
    expect(rec.of('transcript')[0]).toEqual(['transcript', 'assistant', 'Hi!', false]);
    expect(rec.of('audioEnd')).toHaveLength(1);
  });

  it('accepts text frames too', async () => {
    const { ws, rec } = await connectGemini();
    ws.onmessage?.({ data: JSON.stringify({ serverContent: { interrupted: true } }) });
    expect(rec.of('interrupted')).toHaveLength(1);
  });

  it('surfaces user speech from input transcription', async () => {
    const { ws, rec } = await connectGemini();
    ws.push({ serverContent: { inputTranscription: { text: 'नमस्ते' } } });
    expect(rec.of('userSpeech')[0]).toEqual(['userSpeech', true]);
    expect(rec.of('transcript')[0]).toEqual(['transcript', 'user', 'नमस्ते', false]);
  });

  it('resumes the same conversation after a dropped connection', async () => {
    const { ws, rec, fetchMock } = await connectGemini();
    ws.push({ sessionResumptionUpdate: { newHandle: 'handle-1', resumable: true } });
    ws.drop(1011, 'Internal error');
    await until(() => FakeWebSocket.instances.length === 2 && FakeWebSocket.instances[1].sent.length === 1);
    const second = FakeWebSocket.instances[1];
    expect(second.sent[0].setup.sessionResumption).toEqual({ handle: 'handle-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1); // token reused for resumption
    second.push({ setupComplete: {} });
    await until(() => rec.of('status').some((c) => c[1] === 'ready' && rec.of('status').indexOf(c) > 1));
    expect(rec.of('status').map((c) => c[1])).toContain('reconnecting');
  });

  it('reconnects proactively on GoAway', async () => {
    const { ws } = await connectGemini();
    ws.push({ sessionResumptionUpdate: { newHandle: 'h2', resumable: true } });
    ws.push({ goAway: { timeLeft: '10s' } });
    await until(() => FakeWebSocket.instances.length === 2 && FakeWebSocket.instances[1].sent.length === 1);
    expect(ws.closed?.reason).toBe('go-away');
    expect(FakeWebSocket.instances[1].sent[0].setup.sessionResumption.handle).toBe('h2');
  });

  it('treats auth / quota closes as fatal', async () => {
    const { ws, rec } = await connectGemini();
    ws.drop(1011, 'You exceeded your current quota');
    await tick(10);
    expect((rec.of('error')[0][1] as AppError).code).toBe('quota');
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('rejects connect when the handshake is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sessionResponse()));
    const provider = new GeminiLiveProvider(recorder().events, FakeWebSocket as unknown as new (url: string) => WebSocket);
    const connecting = provider.connect(OPTIONS);
    await until(() => FakeWebSocket.instances.length === 1);
    FakeWebSocket.instances[0].drop(1007, 'Missing or malformed auth token in request.');
    await expect(connecting).rejects.toMatchObject({ code: 'auth' });
  });

  it('maps server-side session errors (e.g. provider not configured)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { code: 'provider-unconfigured', message: 'x' } }, { status: 503 })));
    const provider = new GeminiLiveProvider(recorder().events, FakeWebSocket as unknown as new (url: string) => WebSocket);
    await expect(provider.connect(OPTIONS)).rejects.toMatchObject({ code: 'provider-unconfigured' });
  });

  it('signals audioStreamEnd when muted and closes cleanly on disconnect', async () => {
    const { provider, ws, rec } = await connectGemini();
    provider.setInputActive(false);
    expect(ws.sent.at(-1)).toEqual({ realtimeInput: { audioStreamEnd: true } });
    provider.sendAudio(tone(200, 0.032));
    expect(ws.sent).toHaveLength(2);
    provider.disconnect();
    expect(ws.closed?.code).toBe(1000);
    expect(rec.of('status').at(-1)?.[1]).toBe('closed');
  });
});

// ---------------------------------------------------------------------------------------------

const speech = (n: number) => Array.from({ length: n }, () => new Int16Array(512).fill(4000));
const silence = (n: number) => Array.from({ length: n }, () => new Int16Array(512));

function ndjson(events: unknown[], hold?: Promise<void>): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        for (const e of events) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
        if (hold) await hold;
        controller.close();
      },
    }),
  );
}

function groqFetch(turn: (init: RequestInit, call: number) => Response | Promise<Response>) {
  let turnCalls = 0;
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url === '/api/session') {
      return Response.json({ provider: 'groq', sessionToken: 'sess', expiresAt: Date.now() + 600_000, maxSessionSeconds: 600, maxTurns: 100 });
    }
    return turn(init, turnCalls++);
  });
}

function speak(provider: GroqPipelineProvider) {
  for (const f of silence(5)) provider.sendAudio(f, 0.001);
  for (const f of speech(20)) provider.sendAudio(f, 0.2);
  for (const f of silence(30)) provider.sendAudio(f, 0.001);
}

describe('Groq pipeline provider', () => {
  it('turns an utterance into a streamed spoken reply and keeps context', async () => {
    const pcm = tone(300, 0.1, 24000);
    const fetchMock = groqFetch(() =>
      ndjson([
        { t: 'transcript', text: 'hello leemo' },
        { t: 'text', delta: 'Hi ' },
        { t: 'text', delta: 'friend!' },
        { t: 'audio', rate: 24000, data: int16ToBase64(pcm) },
        { t: 'done', text: 'Hi friend!', timings: {} },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const rec = recorder();
    const provider = new GroqPipelineProvider(rec.events, fetchMock as unknown as typeof fetch);
    await provider.connect(OPTIONS);
    speak(provider);
    await until(() => rec.of('audioEnd').length === 1);

    expect(rec.of('thinking')).toHaveLength(1);
    expect(rec.of('userSpeech').map((c) => c[1])).toEqual([true, false]);
    expect(rec.of('transcript').map((c) => c.slice(1))).toEqual([
      ['user', 'hello leemo', true],
      ['assistant', 'Hi ', false],
      ['assistant', 'friend!', false],
      ['assistant', 'Hi friend!', true],
    ]);
    expect((rec.of('audio')[0][1] as Int16Array).length).toBe(pcm.length);

    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['x-leemo-session']).toBe('sess');
    const form = init.body as FormData;
    const wav = new Uint8Array(await (form.get('audio') as Blob).arrayBuffer());
    expect(isWav(wav)).toBe(true);
    expect(parseWav(wav).sampleRate).toBe(16000);
    expect(form.get('history')).toBe('[]');
    expect(form.get('voice')).toBe('hannah');

    speak(provider);
    await until(() => rec.of('audioEnd').length === 2);
    const second = (fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].body as FormData;
    expect(JSON.parse(second.get('history') as string)).toEqual([
      { role: 'user', content: 'hello leemo' },
      { role: 'assistant', content: 'Hi friend!' },
    ]);
  });

  it('barge-in aborts the in-flight turn and flushes playback', async () => {
    let release: () => void = () => {};
    const hold = new Promise<void>((r) => (release = r));
    let signal: AbortSignal | undefined;
    const fetchMock = groqFetch((init) => {
      signal = init.signal ?? undefined;
      return ndjson([{ t: 'transcript', text: 'tell me a story' }, { t: 'text', delta: 'Once upon a time' }, { t: 'audio', rate: 24000, data: int16ToBase64(tone(200, 0.05, 24000)) }], hold);
    });
    vi.stubGlobal('fetch', fetchMock);
    const rec = recorder();
    const provider = new GroqPipelineProvider(rec.events, fetchMock as unknown as typeof fetch);
    await provider.connect(OPTIONS);
    speak(provider);
    await until(() => rec.of('audio').length === 1);
    for (const f of speech(5)) provider.sendAudio(f, 0.2); // user talks over Leemo
    expect(rec.of('interrupted')).toHaveLength(1);
    expect(signal?.aborted).toBe(true);
    release();
  });

  it('refreshes an expired session once and retries', async () => {
    const fetchMock = groqFetch((_, call) =>
      call === 0 ? Response.json({ error: { code: 'session-expired', message: 'x' } }, { status: 401 }) : ndjson([{ t: 'done', text: '', timings: {} }]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const rec = recorder();
    const provider = new GroqPipelineProvider(rec.events, fetchMock as unknown as typeof fetch);
    await provider.connect(OPTIONS);
    speak(provider);
    await until(() => rec.of('audioEnd').length === 1);
    const urls = fetchMock.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls).toEqual(['/api/session', '/api/groq/turn', '/api/session', '/api/groq/turn']);
    expect(rec.of('error')).toHaveLength(0);
  });

  it('ends the session on quota errors but only warns on transient ones', async () => {
    const quota = groqFetch(() => ndjson([{ t: 'error', code: 'quota', message: 'TPD' }]));
    vi.stubGlobal('fetch', quota);
    const a = recorder();
    const p1 = new GroqPipelineProvider(a.events, quota as unknown as typeof fetch);
    await p1.connect(OPTIONS);
    speak(p1);
    await until(() => a.of('error').length === 1);
    expect((a.of('error')[0][1] as AppError).code).toBe('quota');

    const flaky = groqFetch(() => ndjson([{ t: 'error', code: 'upstream', message: 'oops' }]));
    const b = recorder();
    const p2 = new GroqPipelineProvider(b.events, flaky as unknown as typeof fetch);
    await p2.connect(OPTIONS);
    speak(p2);
    await until(() => b.of('notice').length === 1);
    expect(b.of('error')).toHaveLength(0);
  });
});

describe('Echo demo provider', () => {
  it('repeats the utterance pitched up, half-duplex', async () => {
    const rec = recorder();
    const provider = new DemoEchoProvider(rec.events);
    await provider.connect();
    for (const f of speech(20)) provider.sendAudio(f, 0.2);
    for (const f of silence(30)) provider.sendAudio(f, 0.001);
    await until(() => rec.of('audio').length === 1);
    expect(rec.of('audio')[0][2]).toBe(Math.round(16000 * ECHO_PITCH));
    // Ignores the mic while replying.
    for (const f of speech(20)) provider.sendAudio(f, 0.2);
    expect(rec.of('userSpeech').filter((c) => c[1] === true)).toHaveLength(1);
    provider.playbackEnded();
    for (const f of speech(5)) provider.sendAudio(f, 0.2);
    expect(rec.of('userSpeech').filter((c) => c[1] === true)).toHaveLength(2);
  });
});
