import { MIC_FRAME_MS, MIC_SAMPLE_RATE } from '@/lib/config';
import { concatInt16 } from './pcm';
import { VoiceActivityDetector, type VadOptions } from './vad';

export type UtteranceEvent =
  | { type: 'start' }
  | { type: 'end'; pcm: Int16Array; durationMs: number }
  | { type: 'discard' };

/**
 * Segments a mic frame stream into utterances using the VAD, keeping a short
 * pre-roll so word onsets are not clipped. Used by turn-based providers.
 */
export class UtteranceRecorder {
  private readonly vad: VoiceActivityDetector;
  private readonly preroll: Int16Array[] = [];
  private frames: Int16Array[] = [];
  private readonly prerollFrames: number;
  private readonly maxFrames: number;
  private readonly minSpeechMs: number;

  constructor(options: { vad?: Partial<VadOptions>; prerollMs?: number; maxSeconds?: number; minSpeechMs?: number } = {}) {
    this.vad = new VoiceActivityDetector(options.vad);
    this.prerollFrames = Math.ceil((options.prerollMs ?? 320) / MIC_FRAME_MS);
    this.maxFrames = Math.ceil(((options.maxSeconds ?? 28) * 1000) / MIC_FRAME_MS);
    this.minSpeechMs = options.minSpeechMs ?? 280;
  }

  get speaking(): boolean {
    return this.vad.active;
  }

  reset(): void {
    this.vad.reset();
    this.preroll.length = 0;
    this.frames = [];
  }

  push(pcm: Int16Array, level: number): UtteranceEvent | null {
    const event = this.vad.process(level, MIC_FRAME_MS);
    if (event === 'start') {
      this.frames = [...this.preroll, pcm];
      this.preroll.length = 0;
      return { type: 'start' };
    }
    if (this.vad.active) {
      this.frames.push(pcm);
      if (this.frames.length >= this.maxFrames) return this.finish(true);
      return null;
    }
    if (event === 'end') {
      this.frames.push(pcm);
      return this.finish(false);
    }
    this.preroll.push(pcm);
    if (this.preroll.length > this.prerollFrames) this.preroll.shift();
    return null;
  }

  private finish(forced: boolean): UtteranceEvent {
    const speechMs = this.vad.speechDurationMs;
    const frames = this.frames;
    this.frames = [];
    if (forced) this.vad.reset();
    if (speechMs < this.minSpeechMs) return { type: 'discard' };
    // Trim most of the trailing silence the VAD waited through (keep ~200 ms).
    const tailFrames = forced ? 0 : Math.max(0, Math.floor((this.vad.options.endMs - 200) / MIC_FRAME_MS));
    const kept = frames.slice(0, Math.max(1, frames.length - tailFrames));
    const pcm = concatInt16(kept);
    return { type: 'end', pcm, durationMs: Math.round((pcm.length / MIC_SAMPLE_RATE) * 1000) };
  }
}
