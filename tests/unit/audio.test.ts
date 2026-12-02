import { describe, expect, it } from 'vitest';
import { EchoGuard } from '@/lib/audio/echo-guard';
import { CLOSED_MOUTH, LipSyncAnalyzer } from '@/lib/audio/lipsync';
import { base64ToInt16, concatInt16, float32ToInt16, int16ToBase64, int16ToFloat32, rateFromMime, rms } from '@/lib/audio/pcm';
import { UtteranceRecorder } from '@/lib/audio/utterance-recorder';
import { VoiceActivityDetector } from '@/lib/audio/vad';
import { encodeWav, isWav, parseWav } from '@/lib/audio/wav';
import { MIC_FRAME_MS } from '@/lib/config';
import { sine, spectrumDb, tone } from './helpers';

describe('pcm', () => {
  it('round-trips float32 <-> int16 within quantisation error', () => {
    const f = new Float32Array([0, 0.5, -0.5, 1, -1, 1.5, -2]);
    const back = int16ToFloat32(float32ToInt16(f));
    expect(back[1]).toBeCloseTo(0.5, 3);
    expect(back[2]).toBeCloseTo(-0.5, 3);
    expect(back[5]).toBe(1); // clipped
    expect(back[6]).toBe(-1);
  });

  it('round-trips base64 (the Gemini Live wire format)', () => {
    const pcm = tone(440, 0.05);
    const decoded = base64ToInt16(int16ToBase64(pcm));
    expect(Array.from(decoded)).toEqual(Array.from(pcm));
  });

  it('handles subarray views and odd byte counts', () => {
    const pcm = tone(300, 0.02).subarray(10, 50);
    expect(Array.from(base64ToInt16(int16ToBase64(pcm)))).toEqual(Array.from(pcm));
    expect(base64ToInt16(btoa('abc')).length).toBe(1);
  });

  it('parses sample rates from mime types', () => {
    expect(rateFromMime('audio/pcm;rate=24000', 16000)).toBe(24000);
    expect(rateFromMime('audio/L16;codec=pcm;rate=22050', 16000)).toBe(22050);
    expect(rateFromMime('audio/pcm', 24000)).toBe(24000);
    expect(rateFromMime('audio/pcm;rate=9999999', 24000)).toBe(24000);
  });

  it('computes rms and concatenates', () => {
    expect(rms([0.5, -0.5])).toBeCloseTo(0.5);
    expect(concatInt16([new Int16Array([1, 2]), new Int16Array([3])])).toEqual(new Int16Array([1, 2, 3]));
  });
});

describe('wav', () => {
  it('encodes and parses PCM16 mono', () => {
    const pcm = tone(220, 0.1);
    const bytes = encodeWav(pcm, 16000);
    expect(isWav(bytes)).toBe(true);
    const parsed = parseWav(bytes);
    expect(parsed.sampleRate).toBe(16000);
    expect(parsed.channels).toBe(1);
    expect(Array.from(parsed.samples)).toEqual(Array.from(pcm));
  });

  it('downmixes stereo and tolerates streaming (0xFFFFFFFF) sizes and extra chunks', () => {
    const frames = 4;
    const buffer = new ArrayBuffer(44 + 12 + frames * 4);
    const v = new DataView(buffer);
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF');
    v.setUint32(4, 0xffffffff, true);
    w(8, 'WAVE');
    w(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 2, true);
    v.setUint32(24, 24000, true);
    v.setUint16(34, 16, true);
    w(36, 'LIST');
    v.setUint32(40, 4, true);
    w(48, 'data');
    v.setUint32(52, 0xffffffff, true);
    for (let i = 0; i < frames; i++) {
      v.setInt16(56 + i * 4, 1000, true);
      v.setInt16(58 + i * 4, 3000, true);
    }
    const parsed = parseWav(new Uint8Array(buffer));
    expect(parsed.sampleRate).toBe(24000);
    expect(parsed.samples.length).toBe(frames);
    expect(parsed.samples[0]).toBe(2000);
  });

  it('rejects non-wav data', () => {
    expect(() => parseWav(new Uint8Array([1, 2, 3]))).toThrow();
  });
});

describe('voice activity detection', () => {
  it('detects speech start and end with hangover', () => {
    const vad = new VoiceActivityDetector({ startMs: 96, endMs: 640 });
    const events: string[] = [];
    const feed = (level: number, ms: number) => {
      for (let t = 0; t < ms; t += MIC_FRAME_MS) {
        const e = vad.process(level, MIC_FRAME_MS);
        if (e) events.push(e);
      }
    };
    feed(0.002, 1000); // quiet room
    expect(events).toEqual([]);
    feed(0.1, 600); // speech
    expect(events).toEqual(['start']);
    feed(0.002, 300); // short pause: still speaking
    expect(events).toEqual(['start']);
    feed(0.002, 500); // long pause: end
    expect(events).toEqual(['start', 'end']);
    expect(vad.speechDurationMs).toBeGreaterThan(500);
  });

  it('ignores single-frame clicks', () => {
    const vad = new VoiceActivityDetector();
    expect(vad.process(0.5, MIC_FRAME_MS)).toBeNull();
    expect(vad.process(0.001, MIC_FRAME_MS)).toBeNull();
    expect(vad.active).toBe(false);
  });

  it('adapts its threshold to a noisy room', () => {
    const vad = new VoiceActivityDetector();
    for (let i = 0; i < 100; i++) vad.process(0.01, MIC_FRAME_MS);
    expect(vad.threshold).toBeGreaterThan(0.02);
    expect(vad.active).toBe(false);
  });
});

describe('utterance recorder', () => {
  const frame = (level: number) => ({ pcm: new Int16Array(512).fill(level > 0.05 ? 3000 : 0), level });

  it('emits an utterance with pre-roll and trimmed tail', () => {
    const rec = new UtteranceRecorder({ prerollMs: 128 });
    const events = [];
    for (let i = 0; i < 20; i++) events.push(rec.push(frame(0.001).pcm, 0.001));
    for (let i = 0; i < 30; i++) events.push(rec.push(frame(0.2).pcm, 0.2));
    for (let i = 0; i < 30; i++) events.push(rec.push(frame(0.001).pcm, 0.001));
    const real = events.filter(Boolean);
    expect(real[0]).toEqual({ type: 'start' });
    const end = real.find((e) => e?.type === 'end');
    expect(end).toBeDefined();
    if (end?.type !== 'end') throw new Error('no end');
    // ~30 speech frames + pre-roll + kept tail, at 512 samples per frame
    expect(end.pcm.length / 512).toBeGreaterThan(30);
    expect(end.pcm.length / 512).toBeLessThan(45);
  });

  it('discards blips shorter than the minimum speech duration', () => {
    const rec = new UtteranceRecorder({ minSpeechMs: 400 });
    const events = [];
    for (let i = 0; i < 6; i++) events.push(rec.push(frame(0.2).pcm, 0.2));
    for (let i = 0; i < 40; i++) events.push(rec.push(frame(0.001).pcm, 0.001));
    expect(events.filter(Boolean).map((e) => e?.type)).toEqual(['start', 'discard']);
  });

  it('force-ends very long utterances', () => {
    const rec = new UtteranceRecorder({ maxSeconds: 1 });
    const types = [];
    for (let i = 0; i < 60; i++) types.push(rec.push(frame(0.2).pcm, 0.2)?.type);
    expect(types).toContain('end');
  });
});

describe('echo guard', () => {
  it('passes everything when Leemo is silent', () => {
    const guard = new EchoGuard();
    expect(guard.process(0.001, 0, false, 32)).toBe(true);
  });

  it('blocks speaker bleed while Leemo talks', () => {
    const guard = new EchoGuard();
    for (let i = 0; i < 20; i++) expect(guard.process(0.03, 0.2, true, 32)).toBe(false);
  });

  it('opens for a real barge-in and holds briefly', () => {
    const guard = new EchoGuard();
    guard.process(0.3, 0.1, true, 32);
    expect(guard.process(0.3, 0.1, true, 32)).toBe(true); // 64 ms above gate
    expect(guard.process(0.01, 0.1, true, 32)).toBe(true); // hold
    for (let i = 0; i < 20; i++) guard.process(0.01, 0.1, true, 32);
    expect(guard.process(0.01, 0.1, true, 32)).toBe(false);
  });
});

describe('lip-sync', () => {
  const RATE = 48000;
  const run = (samples: Float32Array | null, level: number, frames = 20) => {
    const lip = new LipSyncAnalyzer();
    const spectrum = samples ? spectrumDb(samples, RATE) : null;
    let w = lip.weights;
    for (let i = 0; i < frames; i++) w = lip.update(level, spectrum, RATE, 1 / 60);
    return w;
  };

  it('keeps the mouth closed in silence', () => {
    const w = run(null, 0);
    expect(w).toEqual(CLOSED_MOUTH);
  });

  it('opens the mouth for loud low vowels', () => {
    const w = run(sine(500, 512, RATE), 0.25);
    expect(w.open).toBeGreaterThan(0.5);
    expect(w.open).toBeGreaterThan(w.wide);
  });

  it('spreads the lips for high-F2 sounds', () => {
    const low = run(sine(500, 512, RATE), 0.25);
    const high = run(sine(1800, 512, RATE), 0.25);
    expect(high.wide).toBeGreaterThan(low.wide);
  });

  it('louder audio opens the mouth more', () => {
    expect(run(sine(600, 512, RATE), 0.3).open).toBeGreaterThan(run(sine(600, 512, RATE, 0.5), 0.03).open);
  });

  it('closes again when playback stops (no lingering animation)', () => {
    const lip = new LipSyncAnalyzer();
    const spectrum = spectrumDb(sine(500, 512, RATE), RATE);
    for (let i = 0; i < 20; i++) lip.update(0.25, spectrum, RATE, 1 / 60);
    expect(lip.weights.open).toBeGreaterThan(0.4);
    for (let i = 0; i < 30; i++) lip.update(0, null, RATE, 1 / 60);
    expect(lip.weights.open).toBeLessThan(0.01);
  });
});
