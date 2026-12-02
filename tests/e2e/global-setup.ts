import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { encodeWav } from '../../src/lib/audio/wav';

/**
 * Generates a speech-like fake microphone signal: voiced "syllables" with a
 * gliding pitch and harmonics (so browser noise suppression keeps them),
 * separated by silences long enough for end-of-utterance detection.
 */
export default async function globalSetup() {
  const rate = 48_000;
  const pattern: Array<[number, boolean]> = [
    [1.5, false],
    [1.4, true],
    [3.0, false],
    [1.4, true],
    [3.0, false],
  ];
  const total = pattern.reduce((s, [d]) => s + d, 0);
  const out = new Int16Array(Math.round(total * rate));
  let i = 0;
  let phase = 0;
  for (const [duration, voiced] of pattern) {
    const n = Math.round(duration * rate);
    for (let k = 0; k < n; k++, i++) {
      if (!voiced) continue;
      const t = k / rate;
      const f0 = 150 + 40 * Math.sin(2 * Math.PI * 1.3 * t);
      phase += (2 * Math.PI * f0) / rate;
      let v = 0;
      for (let h = 1; h <= 8; h++) v += Math.sin(h * phase) / h ** 1.1;
      const syllables = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4.5 * t) ** 2;
      const edge = Math.min(1, k / (rate * 0.05), (n - k) / (rate * 0.05));
      out[i] = Math.round(v * 0.32 * syllables * edge * 32767);
    }
  }
  const file = path.resolve(__dirname, '.fixtures/speech.wav');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, encodeWav(out, rate));
}
