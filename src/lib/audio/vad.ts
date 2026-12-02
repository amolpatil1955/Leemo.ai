/**
 * Lightweight energy-based voice activity detector with an adaptive noise floor.
 * It runs on the 32 ms mic frames the capture worklet already produces, so it
 * costs nothing extra. Used for UI state, the Groq pipeline's end-of-utterance
 * detection and the echo demo.
 */
export interface VadOptions {
  /** Absolute minimum RMS treated as speech. */
  minThreshold: number;
  /** Speech must exceed noiseFloor * ratio. */
  noiseRatio: number;
  /** Consecutive voiced time needed to declare speech start. */
  startMs: number;
  /** Silence needed to declare speech end. */
  endMs: number;
}

export type VadEvent = 'start' | 'end' | null;

export const DEFAULT_VAD: VadOptions = {
  minThreshold: 0.012,
  noiseRatio: 3,
  startMs: 96,
  endMs: 720,
};

export class VoiceActivityDetector {
  readonly options: VadOptions;
  private noiseFloor = 0.004;
  private voicedMs = 0;
  private silentMs = 0;
  private speaking = false;
  private speechMs = 0;

  constructor(options: Partial<VadOptions> = {}) {
    this.options = { ...DEFAULT_VAD, ...options };
  }

  get active(): boolean {
    return this.speaking;
  }

  /** Duration of the current (or just-ended) speech segment. */
  get speechDurationMs(): number {
    return this.speechMs;
  }

  get threshold(): number {
    return Math.max(this.options.minThreshold, this.noiseFloor * this.options.noiseRatio);
  }

  reset(): void {
    this.voicedMs = 0;
    this.silentMs = 0;
    this.speaking = false;
    this.speechMs = 0;
  }

  process(level: number, frameMs: number): VadEvent {
    const threshold = this.threshold;
    const voiced = level > threshold;

    // Track the noise floor only while not speaking: fast down, slow up.
    if (!this.speaking && !voiced) {
      const rate = level < this.noiseFloor ? 0.2 : 0.02;
      this.noiseFloor += (level - this.noiseFloor) * rate;
      this.noiseFloor = Math.min(Math.max(this.noiseFloor, 0.0005), 0.05);
    }

    if (!this.speaking) {
      this.voicedMs = voiced ? this.voicedMs + frameMs : 0;
      if (this.voicedMs >= this.options.startMs) {
        this.speaking = true;
        this.silentMs = 0;
        this.speechMs = this.voicedMs;
        return 'start';
      }
      return null;
    }

    this.speechMs += frameMs;
    // Hysteresis: once speaking, a slightly lower level still counts as voice.
    const stillVoiced = level > threshold * 0.7;
    this.silentMs = stillVoiced ? 0 : this.silentMs + frameMs;
    if (this.silentMs >= this.options.endMs) {
      this.speaking = false;
      this.voicedMs = 0;
      this.speechMs -= this.silentMs;
      return 'end';
    }
    return null;
  }
}
