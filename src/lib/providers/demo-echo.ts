import { MIC_SAMPLE_RATE } from '@/lib/config';
import { UtteranceRecorder } from '@/lib/audio/utterance-recorder';
import type { ProviderEvents, RealtimeProvider } from './types';

/** Playback speed-up that raises the pitch into a cartoon voice. */
export const ECHO_PITCH = 1.42;

/**
 * Echo demo (no AI, no network): Leemo repeats what you said in a higher,
 * funnier voice. It exercises the same audio engine, VAD, lip-sync and
 * animation pipeline as the real providers. Audio never leaves the device.
 */
export class DemoEchoProvider implements RealtimeProvider {
  readonly id = 'demo' as const;
  private readonly recorder = new UtteranceRecorder({ maxSeconds: 8, minSpeechMs: 240 });
  private replying = false;
  private inputActive = true;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly events: ProviderEvents) {}

  async connect(): Promise<void> {
    this.events.status('ready');
  }

  sendAudio(pcm: Int16Array, level: number): void {
    // Half-duplex: ignore the mic while Leemo repeats (prevents echo loops).
    if (this.replying || !this.inputActive) return;
    const event = this.recorder.push(pcm, level);
    if (!event) return;
    if (event.type === 'start') this.events.userSpeech(true);
    else if (event.type === 'discard') this.events.userSpeech(false);
    else {
      this.events.userSpeech(false);
      this.replying = true;
      this.events.thinking();
      // A short beat before answering reads as "Leemo heard you".
      this.timer = setTimeout(() => {
        this.events.audio(event.pcm, Math.round(MIC_SAMPLE_RATE * ECHO_PITCH));
        this.events.audioEnd();
      }, 260);
    }
  }

  setInputActive(active: boolean): void {
    this.inputActive = active;
    if (!active) this.recorder.reset();
  }

  playbackEnded(): void {
    this.replying = false;
    this.recorder.reset();
  }

  disconnect(): void {
    if (this.timer) clearTimeout(this.timer);
    this.replying = false;
    this.recorder.reset();
    this.events.status('closed');
  }
}
