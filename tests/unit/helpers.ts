import { float32ToInt16 } from '@/lib/audio/pcm';

/** Sine tone (optionally with harmonics) as PCM16. */
export function tone(freq: number, seconds: number, rate = 16_000, amp = 0.4, harmonics = 0): Int16Array {
  const n = Math.round(seconds * rate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = Math.sin((2 * Math.PI * freq * i) / rate);
    for (let h = 2; h <= harmonics + 1; h++) v += Math.sin((2 * Math.PI * freq * h * i) / rate) / h;
    out[i] = amp * v * (harmonics ? 0.6 : 1);
  }
  return float32ToInt16(out);
}

/** dB magnitude spectrum like AnalyserNode.getFloatFrequencyData (naive DFT, test-only). */
export function spectrumDb(samples: Float32Array, sampleRate: number, bins = 256): Float32Array {
  const N = bins * 2;
  const out = new Float32Array(bins);
  for (let k = 0; k < bins; k++) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < N; n++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (N - 1));
      const x = (samples[n] ?? 0) * w;
      re += x * Math.cos((2 * Math.PI * k * n) / N);
      im -= x * Math.sin((2 * Math.PI * k * n) / N);
    }
    const mag = Math.sqrt(re * re + im * im) / N;
    out[k] = 20 * Math.log10(mag + 1e-12);
  }
  void sampleRate;
  return out;
}

export function sine(freq: number, n: number, rate: number, amp = 0.5): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return out;
}

/** Builds a ReadableStream from string chunks. */
export function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
}

export async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}
