import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

/** Loads public/worklets/playback-processor.js in a fake AudioWorkletGlobalScope. */
function loadProcessor(rate = 48_000) {
  const source = readFileSync('public/worklets/playback-processor.js', 'utf8');
  let Ctor: (new (options: unknown) => Processor) | null = null;
  class AudioWorkletProcessor {
    port = { postMessage: (m: unknown) => messages.push(m), onmessage: null as null | ((e: { data: unknown }) => void) };
  }
  const messages: unknown[] = [];
  vm.runInNewContext(source, {
    sampleRate: rate,
    AudioWorkletProcessor,
    registerProcessor: (_name: string, c: new (options: unknown) => Processor) => (Ctor = c),
    Math,
    Float32Array,
  });
  const proc = new Ctor!({ processorOptions: { startMs: 120, rebufferMs: 80, endHoldMs: 220 } });
  const send = (data: unknown) => proc.port.onmessage!({ data });
  const render = (frames: number) => {
    const out: number[] = [];
    for (let done = 0; done < frames; done += 128) {
      const block = new Float32Array(128);
      proc.process([], [[block]]);
      out.push(...block);
    }
    return Float32Array.from(out);
  };
  return { send, render, messages };
}

interface Processor {
  port: { onmessage: ((e: { data: unknown }) => void) | null };
  process(inputs: unknown[], outputs: Float32Array[][]): boolean;
}

const sine = (freq: number, seconds: number, rate: number, amp = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate));

/** Power of one frequency (Goertzel) relative to total power, in dB. */
function purityDb(x: Float32Array, freq: number, rate: number): number {
  const k = (2 * Math.PI * freq) / rate;
  let s1 = 0;
  let s2 = 0;
  for (const v of x) {
    const s = v + 2 * Math.cos(k) * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  const tone = (s1 * s1 + s2 * s2 - 2 * Math.cos(k) * s1 * s2) / ((x.length * x.length) / 4) / 2;
  const total = x.reduce((a, v) => a + v * v, 0) / x.length;
  const noise = Math.max(total - tone, 1e-12);
  return 10 * Math.log10(tone / noise);
}

const maxStep = (x: Float32Array) => {
  let m = 0;
  for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
  return m;
};

describe('playback worklet (voice clarity)', () => {
  it('resamples 24 kHz voice to 48 kHz cleanly (high SNR, correct pitch)', () => {
    const { send, render, messages } = loadProcessor();
    send({ type: 'push', samples: sine(3000, 1, 24_000).buffer, rate: 24_000 });
    send({ type: 'drain' });
    const out = render(48_000 * 1.3);
    expect(messages[0]).toEqual({ type: 'started' });
    // Steady-state window (skip fade-in), 0.5 s.
    const steady = out.slice(4800, 4800 + 24_000);
    expect(purityDb(steady, 3000, 48_000)).toBeGreaterThan(45);
    expect(Math.max(...steady.map(Math.abs))).toBeCloseTo(0.5, 1);
    expect(messages.at(-1)).toEqual({ type: 'ended', flushed: false });
  });

  it('does not click on buffer underruns (fades out, re-buffers, fades in)', () => {
    const { send, render, messages } = loadProcessor();
    send({ type: 'push', samples: sine(440, 0.3, 24_000).buffer, rate: 24_000 });
    const first = render(48_000 * 0.6); // plays 0.3 s then starves (no drain: more audio expected)
    send({ type: 'push', samples: sine(440, 0.3, 24_000).buffer, rate: 24_000 });
    send({ type: 'drain' });
    const second = render(48_000 * 0.6);
    const all = new Float32Array([...first, ...second]);
    const natural = 0.5 * 2 * Math.PI * (440 / 48_000); // max slope of the tone itself
    expect(maxStep(all)).toBeLessThan(natural * 1.6);
    expect(messages.filter((m) => (m as { type: string }).type === 'started').length).toBeGreaterThanOrEqual(1);
  });

  it('stops instantly on flush (barge-in) without a click', () => {
    const { send, render, messages } = loadProcessor();
    send({ type: 'push', samples: sine(440, 2, 24_000).buffer, rate: 24_000 });
    const before = render(48_000 * 0.4);
    send({ type: 'flush' });
    const after = render(48_000 * 0.05);
    expect(messages).toContainEqual({ type: 'ended', flushed: true });
    expect(maxStep(new Float32Array([...before, ...after]))).toBeLessThan(0.5 * 2 * Math.PI * (440 / 48_000) * 1.6);
    expect(Math.abs(after.at(-1)!)).toBeLessThan(1e-6);
  });

  it('waits for the jitter buffer before starting', () => {
    const { send, render, messages } = loadProcessor();
    send({ type: 'push', samples: sine(440, 0.05, 24_000).buffer, rate: 24_000 }); // 50 ms < 120 ms threshold
    const out = render(48_000 * 0.1);
    expect(messages).toHaveLength(0);
    expect(Math.max(...out.map(Math.abs))).toBe(0);
    send({ type: 'drain' }); // end of a short reply: play it anyway
    render(48_000 * 0.1);
    expect(messages[0]).toEqual({ type: 'started' });
  });
});
