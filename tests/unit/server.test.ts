import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeWav } from '@/lib/audio/wav';
import { int16ToBase64 } from '@/lib/audio/pcm';
import { LOCKED_FIELDS, buildLiveSetup, decodeSpeechPart, mintLiveToken, streamGeminiSpeech } from '@/server/gemini';
import { looksLikeNoSpeech, reasoningParams, streamChat, synthesizeOrpheus, transcribe } from '@/server/groq';
import { clientIp, isAllowedOrigin } from '@/server/http';
import { buildPersona } from '@/server/persona';
import { MemoryRateLimitStore } from '@/server/rate-limit';
import { signSession, verifySession } from '@/server/session-token';
import { upstreamErrorFrom } from '@/server/upstream-error';
import { ValidationError, parseHistory, parseSessionRequest } from '@/server/validation';
import type { ServerEnv } from '@/server/env';
import { collect, streamOf, tone } from './helpers';

const env = (overrides: Partial<ServerEnv> = {}) => ({ allowedOrigins: [], ...overrides }) as ServerEnv;

afterEach(() => vi.unstubAllGlobals());

describe('session tokens', () => {
  it('signs and verifies', () => {
    const token = signSession({ sid: 'abc', prv: 'groq', exp: 2_000_000_000 }, 'secret');
    expect(verifySession(token, 'secret')?.sid).toBe('abc');
  });

  it('rejects tampering, wrong secrets and expiry', () => {
    const token = signSession({ sid: 'abc', prv: 'groq', exp: 1000 }, 'secret');
    expect(verifySession(token, 'secret', 999)).not.toBeNull();
    expect(verifySession(token, 'secret', 1001)).toBeNull();
    expect(verifySession(token, 'other', 999)).toBeNull();
    const [payload, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sid: 'x', prv: 'groq', exp: 9e9 })).toString('base64url');
    expect(verifySession(`${forged}.${sig}`, 'secret', 999)).toBeNull();
    expect(verifySession(`${payload}.${sig}.x`, 'secret', 999)).toBeNull();
    expect(verifySession(null, 'secret')).toBeNull();
  });

  it('works without a configured secret (per-process fallback)', () => {
    const token = signSession({ sid: 's', prv: 'groq', exp: 2_000_000_000 }, '');
    expect(verifySession(token, '')).not.toBeNull();
  });
});

describe('rate limiting', () => {
  it('enforces a sliding window and reports retry-after', () => {
    const store = new MemoryRateLimitStore();
    const now = 1_000_000;
    expect(store.hit('ip', 2, 60_000, now).ok).toBe(true);
    expect(store.hit('ip', 2, 60_000, now + 1).ok).toBe(true);
    const blocked = store.hit('ip', 2, 60_000, now + 2);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);
    expect(store.hit('other', 2, 60_000, now + 2).ok).toBe(true);
    expect(store.hit('ip', 2, 60_000, now + 60_001).ok).toBe(true);
  });
});

describe('input validation', () => {
  it('accepts valid session requests', () => {
    expect(parseSessionRequest({ provider: 'gemini', voice: 'Puck', language: 'hi' })).toEqual({ provider: 'gemini', voice: 'Puck', language: 'hi' });
    expect(parseSessionRequest({ provider: 'groq' }).language).toBe('auto');
  });

  it.each([
    [null],
    [[]],
    [{ provider: 'grok' }],
    [{ provider: 'gemini', voice: 'NotAVoice' }],
    [{ provider: 'gemini', language: 'fr' }],
    [{ provider: 'gemini', apiKey: 'x' }],
  ])('rejects %j', (body) => {
    expect(() => parseSessionRequest(body)).toThrow(ValidationError);
  });

  it('validates and trims history', () => {
    const history = parseHistory(JSON.stringify([{ role: 'user', content: '  hi ' }, { role: 'assistant', content: 'x'.repeat(5000) }]));
    expect(history[0].content).toBe('hi');
    expect(history[1].content.length).toBe(1200);
    expect(() => parseHistory('[{"role":"system","content":"x"}]')).toThrow(ValidationError);
    expect(() => parseHistory('{')).toThrow(ValidationError);
    expect(parseHistory(null)).toEqual([]);
  });
});

describe('origin checks', () => {
  const req = (headers: Record<string, string>) => new Request('http://localhost/api/session', { method: 'POST', headers });

  it('allows same-origin and non-browser requests', () => {
    expect(isAllowedOrigin(req({ origin: 'http://localhost:3000', host: 'localhost:3000' }), env())).toBe(true);
    expect(isAllowedOrigin(req({ host: 'localhost:3000' }), env())).toBe(true);
  });

  it('blocks cross-site browsers unless allow-listed', () => {
    expect(isAllowedOrigin(req({ origin: 'https://evil.example', host: 'leemo.app' }), env())).toBe(false);
    expect(isAllowedOrigin(req({ origin: 'https://leemo.app', host: 'x', 'sec-fetch-site': 'cross-site' }), env())).toBe(false);
    expect(isAllowedOrigin(req({ origin: 'https://app.leemo.ai', host: 'api.leemo.ai' }), env({ allowedOrigins: ['https://app.leemo.ai'] }))).toBe(true);
  });

  it('extracts the client ip', () => {
    expect(clientIp(req({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('1.2.3.4');
    expect(clientIp(req({}))).toBe('local');
  });
});

describe('persona', () => {
  it('asks for Devanagari only when the voice can read it', () => {
    expect(buildPersona({ mode: 'pipeline', devanagariOk: true, language: 'auto' })).toMatch(/Devanagari/);
    const latin = buildPersona({ mode: 'pipeline', devanagariOk: false, language: 'hi' });
    expect(latin).toMatch(/Latin \(Roman\) script/);
    expect(latin).toMatch(/prefers Hindi/);
    expect(buildPersona({ mode: 'live', devanagariOk: true, language: 'auto' })).toMatch(/Leemo/);
  });
});

describe('upstream errors', () => {
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'retry-after': '7' } });
  it('maps provider failures without leaking details', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await upstreamErrorFrom('Groq', res(429, { error: { message: 'Rate limit reached on tokens per minute (TPM)', code: 'rate_limit_exceeded' } }))).code).toBe('rate-limited');
    expect((await upstreamErrorFrom('Groq', res(429, { error: { message: 'limit on tokens per day (TPD)' } }))).code).toBe('quota');
    expect((await upstreamErrorFrom('Gemini', res(403, { error: { message: 'API key not valid' } }))).code).toBe('auth');
    const terms = await upstreamErrorFrom('Groq', res(400, { error: { message: 'requires terms acceptance', code: 'model_terms_required' } }));
    expect(terms.code).toBe('auth');
    expect(terms.message).toMatch(/accept the model terms/);
    expect((await upstreamErrorFrom('Groq', res(500, {}))).code).toBe('upstream');
  });
});

describe('Gemini server helpers', () => {
  it('builds a native-audio setup without fields that 3.8 Live rejects', () => {
    const setup = buildLiveSetup({ model: 'gemini-3.8-live', voice: 'Puck', systemInstruction: 'hi' }) as Record<string, any>;
    expect(setup.model).toBe('models/gemini-3.8-live');
    expect(setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Puck');
    expect(setup.responseModalities).toBeUndefined();
    expect(setup.generationConfig.thinkingConfig).toBeUndefined();
    expect(setup.proactivity).toBeUndefined();
    expect(setup.realtimeInputConfig.activityHandling).toBe('START_OF_ACTIVITY_INTERRUPTS');
    expect(LOCKED_FIELDS).not.toMatch(/sessionResumption/);
  });

  it('mints ephemeral tokens with the raw v1beta REST shape', async () => {
    const fetchMock = vi.fn(async () => Response.json({ name: 'auth_tokens/abc' }));
    vi.stubGlobal('fetch', fetchMock);
    const setup = buildLiveSetup({ model: 'm', voice: 'Puck', systemInstruction: 'hi' });
    const minted = await mintLiveToken({ apiKey: 'k', setup, sessionSeconds: 600, now: 0 });
    expect(minted.token).toBe('auth_tokens/abc');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/auth_tokens');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
    const body = JSON.parse(init.body as string);
    expect(body.uses).toBe(1);
    // Every field in the token's setup must be covered by the field mask (live API rule).
    expect(Object.keys(body.bidiGenerateContentSetup).sort()).toEqual(['generationConfig', 'model', 'realtimeInputConfig', 'systemInstruction']);
    expect(body.bidiGenerateContentSetup.inputAudioTranscription).toBeUndefined();
    expect(body.liveConnectConstraints).toBeUndefined();
    expect(body.fieldMask).toBe(LOCKED_FIELDS);
    expect(new Date(body.newSessionExpireTime).getTime()).toBe(90_000);
    expect(new Date(body.expireTime).getTime()).toBe(720_000);
  });

  it('streams Gemini TTS audio from SSE', async () => {
    const pcm = tone(300, 0.05, 24000);
    const chunk = JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: int16ToBase64(pcm) } }] } }] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(streamOf([`data: ${chunk}\n\n`, `data: ${chunk}\n\n`]))));
    const pieces = await collect(streamGeminiSpeech({ apiKey: 'k', model: 'gemini-3.8-flash-lite-tts', voice: 'Puck', text: 'नमस्ते' }));
    expect(pieces).toHaveLength(2);
    expect(pieces[0].rate).toBe(24000);
    expect(pieces[0].pcm.length).toBe(pcm.length);
  });

  it('decodes WAV-wrapped speech parts too', () => {
    const wav = encodeWav(tone(200, 0.02, 16000), 16000);
    const decoded = decodeSpeechPart(Buffer.from(wav).toString('base64'), 'audio/wav');
    expect(decoded.rate).toBe(16000);
  });
});

describe('Groq server helpers', () => {
  it('filters Whisper hallucinations on silence', () => {
    expect(looksLikeNoSpeech('Thank you.', [], 1)).toBe(true);
    expect(looksLikeNoSpeech('', [], 1)).toBe(true);
    expect(looksLikeNoSpeech('Hi', [{ no_speech_prob: 0.9, avg_logprob: -1.2 }], 1)).toBe(true);
    expect(looksLikeNoSpeech('Thank you so much for explaining black holes to me', [{ no_speech_prob: 0.01, avg_logprob: -0.2 }], 4)).toBe(false);
    expect(looksLikeNoSpeech('आज मौसम कैसा है', [{ no_speech_prob: 0.05, avg_logprob: -0.3 }], 2)).toBe(false);
  });

  it('hides reasoning per model family', () => {
    expect(reasoningParams('openai/gpt-oss-120b')).toEqual({ reasoning_effort: 'low', include_reasoning: false });
    expect(reasoningParams('qwen/qwen3.8-27b')).toEqual({ reasoning_effort: 'none', reasoning_format: 'hidden' });
    expect(reasoningParams('other')).toEqual({});
  });

  it('transcribes with verbose_json', async () => {
    const fetchMock = vi.fn(async () => Response.json({ text: ' Hello Leemo ', language: 'en', duration: 1.4, segments: [{ no_speech_prob: 0.01, avg_logprob: -0.1 }] }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await transcribe({ apiKey: 'gsk_x', model: 'whisper-large-v3-turbo', audio: new Blob([new Uint8Array(10)]), language: 'hi' });
    expect(result).toEqual({ text: 'Hello Leemo', language: 'en', likelyNoSpeech: false });
    const form = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get('response_format')).toBe('verbose_json');
    expect(form.get('language')).toBe('hi');
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
  });

  it('streams chat deltas and surfaces mid-stream errors', async () => {
    const sse = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(streamOf([sse({ choices: [{ delta: { role: 'assistant', content: '' } }] }), sse({ choices: [{ delta: { content: 'Hi ' } }] }), sse({ choices: [{ delta: { content: 'there' } }] }), 'data: [DONE]\n\n']))),
    );
    expect((await collect(streamChat({ apiKey: 'k', model: 'openai/gpt-oss-120b', messages: [] }))).join('')).toBe('Hi there');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(streamOf([sse({ choices: [], x_groq: { error: 'overloaded' } })]))));
    await expect(collect(streamChat({ apiKey: 'k', model: 'm', messages: [] }))).rejects.toThrow(/overloaded/);
  });

  it('parses Orpheus WAV output and caps input at 200 chars', async () => {
    const fetchMock = vi.fn(async () => new Response(encodeWav(tone(250, 0.1, 24000), 24000)));
    vi.stubGlobal('fetch', fetchMock);
    const out = await synthesizeOrpheus({ apiKey: 'k', model: 'canopylabs/orpheus-v1-english', voice: 'hannah', text: 'x'.repeat(300) });
    expect(out.rate).toBe(24000);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.input.length).toBe(200);
    expect(body.response_format).toBe('wav');
  });
});
