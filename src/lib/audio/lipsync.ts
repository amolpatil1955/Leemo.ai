/**
 * Audio-driven lip-sync.
 *
 * Converts the *actual playback signal* (an AnalyserNode placed after the
 * playback worklet) into mouth morph weights every rendered frame:
 *
 *   loudness           -> jaw open
 *   low-band energy    -> open vowels (a / o)
 *   F2-band energy     -> spread vowels (e / i)        -> "wide"
 *   low without F2     -> rounded vowels (o / u)       -> "round"
 *   high-band hiss     -> sibilants (s / sh / f): teeth together, lips spread
 *   sudden energy drop -> plosive / bilabial closure (m / b / p)
 *
 * No viseme data is available from either provider, so formant-band
 * heuristics on the real output audio are used, which keeps the mouth in
 * sync with exactly what is heard (including after interruptions).
 */
export interface MouthWeights {
  open: number;
  wide: number;
  round: number;
}

export const CLOSED_MOUTH: MouthWeights = Object.freeze({ open: 0, wide: 0, round: 0 });

const BANDS = {
  low: [200, 900],
  mid: [900, 2600],
  high: [3200, 8000],
} as const;

/** Mean linear magnitude of the analyser bins inside [lo, hi] Hz. */
export function bandEnergy(freqDb: Float32Array, sampleRate: number, lo: number, hi: number): number {
  const binHz = sampleRate / 2 / freqDb.length;
  const start = Math.max(0, Math.floor(lo / binHz));
  const end = Math.min(freqDb.length - 1, Math.ceil(hi / binHz));
  if (end < start) return 0;
  let sum = 0;
  for (let i = start; i <= end; i++) {
    const db = freqDb[i];
    sum += Number.isFinite(db) ? Math.pow(10, db / 20) : 0;
  }
  return sum / (end - start + 1);
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class LipSyncAnalyzer {
  private current: MouthWeights = { open: 0, wide: 0, round: 0 };
  private envelope = 0;

  reset(): void {
    this.current = { open: 0, wide: 0, round: 0 };
    this.envelope = 0;
  }

  get weights(): MouthWeights {
    return this.current;
  }

  /**
   * @param level   RMS of the latest time-domain window (0..1)
   * @param freqDb  AnalyserNode.getFloatFrequencyData output (dBFS per bin)
   * @param sampleRate AudioContext sample rate
   * @param dt      seconds since the previous update
   */
  update(level: number, freqDb: Float32Array | null, sampleRate: number, dt: number): MouthWeights {
    const db = 20 * Math.log10(level + 1e-9);
    // -50 dBFS is silence, -16 dBFS is a fully open shout.
    const loud = clamp01((db + 50) / 34);

    let open = loud;
    let wide = 0;
    let round = 0;

    if (freqDb && loud > 0.02) {
      const low = bandEnergy(freqDb, sampleRate, BANDS.low[0], BANDS.low[1]);
      const mid = bandEnergy(freqDb, sampleRate, BANDS.mid[0], BANDS.mid[1]);
      const high = bandEnergy(freqDb, sampleRate, BANDS.high[0], BANDS.high[1]);
      const total = low + mid + high + 1e-9;
      const lowShare = low / total;
      const midShare = mid / total;
      const hiss = clamp01((high / total - 0.25) * 2.5);

      open = loud * (0.45 + 0.55 * lowShare) * (1 - 0.7 * hiss);
      wide = loud * clamp01(midShare * 1.8 - 0.25) + 0.5 * hiss * loud;
      round = loud * clamp01(lowShare * 1.4 - midShare * 1.6 - 0.15);
    }

    // Closure on sharp energy drops (consonants between syllables).
    const drop = this.envelope - loud;
    this.envelope += (loud - this.envelope) * Math.min(1, dt * 18);
    if (drop > 0.18) open *= 0.35;

    // Fast attack, slower release, so syllables read clearly at 60 fps.
    const smooth = (prev: number, target: number) => {
      const rate = target > prev ? 28 : 14;
      return prev + (target - prev) * Math.min(1, dt * rate);
    };
    this.current = {
      open: clamp01(smooth(this.current.open, open * 1.15)),
      wide: clamp01(smooth(this.current.wide, wide)),
      round: clamp01(smooth(this.current.round, round)),
    };
    return this.current;
  }
}
