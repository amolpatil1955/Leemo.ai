/** PCM helpers that work in both the browser and Node (btoa/atob exist in Node 18+). */

export function int16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / (pcm[i] < 0 ? 0x8000 : 0x7fff);
  return out;
}

export function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

const CHUNK = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Little-endian PCM16 -> base64 (the wire format of Gemini Live and our NDJSON stream). */
export function int16ToBase64(pcm: Int16Array): string {
  return bytesToBase64(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
}

export function base64ToInt16(base64: string): Int16Array {
  const bytes = base64ToBytes(base64);
  const even = bytes.byteLength - (bytes.byteLength % 2);
  // Copy into an aligned buffer so the Int16Array view is always valid.
  const aligned = new Uint8Array(even);
  aligned.set(bytes.subarray(0, even));
  return new Int16Array(aligned.buffer);
}

/** Parses the sample rate out of mime types such as `audio/pcm;rate=24000` or `audio/L16;codec=pcm;rate=24000`. */
export function rateFromMime(mime: string | undefined, fallback: number): number {
  if (!mime) return fallback;
  const match = /rate=(\d+)/i.exec(mime);
  const rate = match ? Number(match[1]) : NaN;
  return Number.isFinite(rate) && rate >= 4000 && rate <= 96000 ? rate : fallback;
}

export function rms(samples: ArrayLike<number>, scale = 1): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / scale;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/** Concatenates Int16Array chunks. */
export function concatInt16(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
