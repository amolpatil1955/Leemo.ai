import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeWav } from '@/lib/audio/wav';
import { int16ToBase64 } from '@/lib/audio/pcm';
import type { TurnEvent } from '@/lib/protocol';
import { readNdjson } from '@/lib/text/streams';
import { signSession } from '@/server/session-token';
import { collect, streamOf, tone } from './helpers';

vi.mock('next/server', () => ({ connection: async () => {} }));

const { GET: getProviders } = await import('@/app/api/providers/route');
const { POST: postSession } = await import('@/app/api/session/route');
const { POST: postTurn } = await import('@/app/api/groq/turn/route');

let ipCounter = 0;
const nextIp = () => `10.0.0.${++ipCounter}`;

function sessionRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: 'localhost:3000', origin: 'http://localhost:3000', 'x-forwarded-for': nextIp(), ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv('GEMINI_API_KEY', 'gem-secret-key');
  vi.stubEnv('GROQ_API_KEY', 'gsk_secret');
  vi.stubEnv('SESSION_SECRET', 'test-secret');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('GET /api/providers', () => {
  it('reports availability without exposing keys', async () => {
    const res = await getProviders();
    const text = await res.text();
    expect(text).not.toContain('gem-secret-key');
    expect(text).not.toContain('gsk_secret');
    const info = JSON.parse(text);
    expect(info.gemini.available).toBe(true);
    expect(info.groq.ttsEngines).toEqual(['gemini', 'groq']);
    expect(info.defaultProvider).toBe('gemini');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('falls back to demo when no keys are configured', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    const info = await (await getProviders()).json();
    expect(info.defaultProvider).toBe('demo');
    expect(info.groq.available).toBe(false);
  });
});

describe('POST /api/session', () => {
  it('mints a Gemini ephemeral token server-side and never returns the API key', async () => {
    const fetchMock = vi.fn(async () => Response.json({ name: 'auth_tokens/eph' }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await postSession(sessionRequest({ provider: 'gemini', voice: 'Leda' }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('gem-secret-key');
    const body = JSON.parse(text);
    expect(body.token).toBe('auth_tokens/eph');
    expect(body.wsUrl).toContain('BidiGenerateContentConstrained');
    expect(body.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Leda');
    expect(body.setup.systemInstruction.parts[0].text).toMatch(/Leemo/);
  });

  it('issues a signed Groq session token', async () => {
    const res = await postSession(sessionRequest({ provider: 'groq' }));
    const body = await res.json();
    expect(body.provider).toBe('groq');
    expect(body.sessionToken.split('.')).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain('gsk_secret');
  });

  it('returns 503 when the provider has no key', async () => {
    vi.stubEnv('GROQ_API_KEY', '');
    const res = await postSession(sessionRequest({ provider: 'groq' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('provider-unconfigured');
  });

  it('rejects cross-origin and invalid requests', async () => {
    expect((await postSession(sessionRequest({ provider: 'groq' }, { origin: 'https://evil.example' }))).status).toBe(403);
    expect((await postSession(sessionRequest('{not json'))).status).toBe(400);
    expect((await postSession(sessionRequest({ provider: 'openai' }))).status).toBe(400);
    expect((await postSession(sessionRequest('x'.repeat(10_000)))).status).toBe(400);
  });

  it('rate-limits session creation per IP', async () => {
    const ip = '192.168.50.50';
    let last: Response | null = null;
    for (let i = 0; i < 13; i++) last = await postSession(sessionRequest({ provider: 'groq' }, { 'x-forwarded-for': ip }));
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('passes upstream rate limits through as 429', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'slow down', status: 'RESOURCE_EXHAUSTED' } }, { status: 429 })));
    const res = await postSession(sessionRequest({ provider: 'gemini' }));
    expect(res.status).toBe(429);
  });
});

describe('POST /api/groq/turn', () => {
  const token = () => signSession({ sid: `s${Math.random()}`, prv: 'groq', exp: Math.floor(Date.now() / 1000) + 600 }, 'test-secret');

  function turnRequest(form: FormData, headers: Record<string, string> = {}) {
    return new Request('http://localhost:3000/api/groq/turn', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'x-forwarded-for': nextIp(), 'x-leemo-session': token(), ...headers },
      body: form,
    });
  }

  function utterance(rate = 16000) {
    const form = new FormData();
    form.append('audio', new Blob([encodeWav(tone(200, 0.8, rate), rate)], { type: 'audio/wav' }), 'speech.wav');
    form.append('history', JSON.stringify([{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello!' }]));
    form.append('tts', 'auto');
    form.append('language', 'auto');
    return form;
  }

  function mockUpstreams(chat: string[], sttText = 'kaise ho Leemo?') {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url.endsWith('/audio/transcriptions')) {
        return Response.json({ text: sttText, language: 'hi', duration: 0.8, segments: [{ no_speech_prob: 0.02, avg_logprob: -0.2 }] });
      }
      if (url.endsWith('/chat/completions')) {
        const body = JSON.parse(init.body as string);
        expect(body.messages[0].role).toBe('system');
        expect(body.messages.at(-1)).toEqual({ role: 'user', content: sttText });
        expect(body.messages).toHaveLength(4);
        return new Response(streamOf([...chat.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`), 'data: [DONE]\n\n']));
      }
      if (url.includes(':streamGenerateContent')) {
        const part = { inlineData: { mimeType: 'audio/L16;rate=24000', data: int16ToBase64(tone(300, 0.2, 24000)) } };
        return new Response(streamOf([`data: ${JSON.stringify({ candidates: [{ content: { parts: [part] } }] })}\n\n`]));
      }
      if (url.endsWith('/audio/speech')) return new Response(encodeWav(tone(300, 0.2, 24000), 24000));
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return calls;
  }

  it('runs STT -> LLM -> TTS and streams NDJSON events', async () => {
    const calls = mockUpstreams(['मैं ', 'बढ़िया हूँ! ', 'और आप?']);
    const res = await postTurn(turnRequest(utterance()));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const events = await collect(readNdjson<TurnEvent>(res.body!));
    expect(events[0]).toEqual({ t: 'transcript', text: 'kaise ho Leemo?', language: 'hi' });
    expect(events.filter((e) => e.t === 'text').map((e) => (e as { delta: string }).delta).join('')).toBe('मैं बढ़िया हूँ! और आप?');
    expect(events.some((e) => e.t === 'audio')).toBe(true);
    expect(events.at(-1)).toMatchObject({ t: 'done', text: 'मैं बढ़िया हूँ! और आप?' });
    // Auto engine + Gemini key => multilingual Gemini TTS for Hindi.
    expect(calls.some((u) => u.includes('gemini-3.8-flash-lite-tts:streamGenerateContent'))).toBe(true);
    expect(calls.some((u) => u.endsWith('/audio/speech'))).toBe(false);
  });

  it('uses Groq Orpheus when selected and skips scripts it cannot read', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const calls = mockUpstreams(['Hello there! ', 'नमस्ते।']);
    const form = utterance();
    form.set('tts', 'groq');
    form.append('voice', 'troy');
    const events = await collect(readNdjson<TurnEvent>((await postTurn(turnRequest(form))).body!));
    expect(calls.filter((u) => u.endsWith('/audio/speech'))).toHaveLength(1);
    expect(events.some((e) => e.t === 'notice')).toBe(true);
  });

  it('falls back to the other voice engine when one fails (e.g. Orpheus terms not accepted)', async () => {
    const calls = mockUpstreams(['Hello there! ', 'How are you?']);
    const base = (globalThis.fetch as unknown as { getMockImplementation(): (url: string, init: RequestInit) => Promise<Response> }).getMockImplementation();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/audio/speech')) {
          calls.push(url);
          return Response.json({ error: { message: 'requires terms acceptance', code: 'model_terms_required' } }, { status: 400 });
        }
        return base(url, init);
      }),
    );
    const form = utterance();
    form.set('tts', 'groq');
    const events = await collect(readNdjson<TurnEvent>((await postTurn(turnRequest(form))).body!));
    expect(events.filter((e) => e.t === 'audio').length).toBeGreaterThan(0);
    const notices = events.filter((e) => e.t === 'notice') as Array<{ message: string }>;
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toMatch(/Groq Orpheus voice is unavailable.*Gemini/);
    // Only the chunks already synthesizing in parallel (lookahead 2) try Orpheus; later ones go straight to Gemini.
    expect(calls.filter((u) => u.endsWith('/audio/speech')).length).toBeLessThanOrEqual(2);
  });

  it('requires a valid session token', async () => {
    const res = await postTurn(turnRequest(utterance(), { 'x-leemo-session': 'forged.token' }));
    expect(res.status).toBe(401);
  });

  it('validates the audio', async () => {
    const wrongRate = await postTurn(turnRequest(utterance(44100)));
    expect(wrongRate.status).toBe(400);
    const notWav = new FormData();
    notWav.append('audio', new Blob([new Uint8Array(1000)]), 'x.wav');
    expect((await postTurn(turnRequest(notWav))).status).toBe(400);
    const badVoice = utterance();
    badVoice.append('voice', 'NotAVoice');
    expect((await postTurn(turnRequest(badVoice))).status).toBe(400);
    const huge = await postTurn(turnRequest(utterance(), { 'content-length': '50000000' }));
    expect(huge.status).toBe(413);
  });

  it('reports upstream failures inside the stream', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Invalid API Key' } }, { status: 401 })));
    const events = await collect(readNdjson<TurnEvent>((await postTurn(turnRequest(utterance()))).body!));
    expect(events).toEqual([{ t: 'error', code: 'auth', message: 'Groq STT returned 401' }]);
  });
});
