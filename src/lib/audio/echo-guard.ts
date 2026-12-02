/**
 * Echo guard (a simple double-talk detector).
 *
 * Browser echo cancellation does not always remove audio played through
 * Web Audio, especially on laptop speakers. While Leemo is talking, mic
 * frames are only forwarded when the user is clearly louder than the
 * expected speaker bleed; otherwise silence is sent. This keeps the model
 * from hearing (and interrupting) itself while still allowing barge-in.
 */
export interface EchoGuardOptions {
  /** Minimum mic RMS required to pass while audio is playing. */
  floor: number;
  /** Mic must exceed output RMS times this coupling factor. */
  coupling: number;
  /** Mic must stay above the gate this long before it opens. */
  openMs: number;
  /** Keep the gate open this long after the level drops (word tails). */
  holdMs: number;
}

export const DEFAULT_ECHO_GUARD: EchoGuardOptions = {
  floor: 0.035,
  coupling: 0.65,
  openMs: 64,
  holdMs: 420,
};

export class EchoGuard {
  readonly options: EchoGuardOptions;
  private aboveMs = 0;
  private openUntilMs = 0;
  private clockMs = 0;

  constructor(options: Partial<EchoGuardOptions> = {}) {
    this.options = { ...DEFAULT_ECHO_GUARD, ...options };
  }

  reset(): void {
    this.aboveMs = 0;
    this.openUntilMs = 0;
  }

  /** Returns true when the frame should be forwarded unchanged. */
  process(micLevel: number, outputLevel: number, playing: boolean, frameMs: number): boolean {
    this.clockMs += frameMs;
    if (!playing) {
      this.aboveMs = 0;
      return true;
    }
    const gate = Math.max(this.options.floor, outputLevel * this.options.coupling);
    this.aboveMs = micLevel > gate ? this.aboveMs + frameMs : 0;
    if (this.aboveMs >= this.options.openMs) this.openUntilMs = this.clockMs + this.options.holdMs;
    return this.clockMs <= this.openUntilMs;
  }
}
