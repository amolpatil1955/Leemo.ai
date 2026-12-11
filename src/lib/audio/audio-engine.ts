import { MIC_FRAME_MS, MIC_SAMPLE_RATE } from '@/lib/config';
import { AppError, micErrorFrom } from '@/lib/errors';
import { int16ToFloat32 } from './pcm';

export interface MicFrame {
  /** 16 kHz mono PCM16. */
  pcm: Int16Array;
  /** Frame RMS (0..1). */
  level: number;
}

export interface AudioEngineEvents {
  onFrame?: (frame: MicFrame) => void;
  onPlaybackStart?: () => void;
  onPlaybackEnd?: (flushed: boolean) => void;
  onDeviceLost?: () => void;
}

const WORKLET_BASE = '/worklets';

/**
 * One AudioContext shared by capture and playback.
 *
 *   mic -> MediaStreamSource -> micAnalyser
 *                            -> capture worklet (16 kHz PCM16 frames) -> muted sink
 *   playback worklet -> outputAnalyser (lip-sync, waveform) -> volume -> speakers
 *
 * The output analyser sits *before* the volume node so lip-sync keeps
 * working when the user turns the volume down.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private capture: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private playback: AudioWorkletNode | null = null;
  private volumeNode: GainNode | null = null;
  private events: AudioEngineEvents = {};
  private _playing = false;
  private volume = 0.9;
  private muted = false;
  private timeBuf: Float32Array<ArrayBuffer> | null = null;
  private readonly onTrackEnded = () => this.events.onDeviceLost?.();

  micAnalyser: AnalyserNode | null = null;
  outputAnalyser: AnalyserNode | null = null;

  get running(): boolean {
    return !!this.ctx && this.ctx.state !== 'closed';
  }

  get playing(): boolean {
    return this._playing;
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48_000;
  }

  setEvents(events: AudioEngineEvents): void {
    this.events = events;
  }

  /** Must be called from a user gesture (autoplay policies). */
  async start(options: { deviceId?: string | null } = {}): Promise<void> {
    if (typeof window === 'undefined') throw new AppError('mic-unsupported');
    if (!window.isSecureContext) throw new AppError('insecure-context');
    if (!navigator.mediaDevices?.getUserMedia) throw new AppError('mic-unsupported');
    if (typeof AudioWorkletNode === 'undefined') throw new AppError('mic-unsupported');

    await this.stop();
    try {
      // Create + resume the context synchronously inside the gesture where possible.
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;
      const resume = ctx.resume();
      const stream = await this.openMic(options.deviceId ?? null);
      this.stream = stream;
      await resume;
      await Promise.all([
        ctx.audioWorklet.addModule(`${WORKLET_BASE}/capture-processor.js`),
        ctx.audioWorklet.addModule(`${WORKLET_BASE}/playback-processor.js`),
      ]);
      this.buildGraph(ctx, stream);
    } catch (error) {
      await this.stop();
      throw micErrorFrom(error);
    }
  }

  private async openMic(deviceId: string | null): Promise<MediaStream> {
    const base: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: { ideal: 1 },
    };
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { ...base, deviceId: { exact: deviceId } } : base,
      });
    } catch (error) {
      // A remembered device may have been unplugged: fall back to the default input.
      const name = (error as { name?: string }).name;
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
        return navigator.mediaDevices.getUserMedia({ audio: base });
      }
      throw error;
    }
  }

  private buildGraph(ctx: AudioContext, stream: MediaStream): void {
    const source = ctx.createMediaStreamSource(stream);
    this.source = source;

    const micAnalyser = ctx.createAnalyser();
    micAnalyser.fftSize = 1024;
    micAnalyser.smoothingTimeConstant = 0.6;
    source.connect(micAnalyser);
    this.micAnalyser = micAnalyser;

    const capture = new AudioWorkletNode(ctx, 'leemo-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { targetRate: MIC_SAMPLE_RATE, frameMs: MIC_FRAME_MS },
    });
    capture.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
      this.events.onFrame?.({ pcm: new Int16Array(event.data.pcm), level: event.data.rms });
    };
    // Some engines only pull worklets that reach the destination: route through a muted gain.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(capture);
    capture.connect(sink).connect(ctx.destination);
    this.capture = capture;
    this.sink = sink;

    const playback = new AudioWorkletNode(ctx, 'leemo-playback', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { startMs: 120, rebufferMs: 80, endHoldMs: 260 },
    });
    playback.port.onmessage = (event: MessageEvent<{ type: string; flushed?: boolean }>) => {
      if (event.data.type === 'started') {
        this._playing = true;
        this.events.onPlaybackStart?.();
      } else if (event.data.type === 'ended') {
        this._playing = false;
        this.events.onPlaybackEnd?.(!!event.data.flushed);
      }
    };
    const outputAnalyser = ctx.createAnalyser();
    outputAnalyser.fftSize = 1024;
    outputAnalyser.smoothingTimeConstant = 0.35;
    const volumeNode = ctx.createGain();
    volumeNode.gain.value = this.muted ? 0 : this.volume;
    playback.connect(outputAnalyser).connect(volumeNode).connect(ctx.destination);
    this.playback = playback;
    this.outputAnalyser = outputAnalyser;
    this.volumeNode = volumeNode;

    for (const track of stream.getAudioTracks()) track.addEventListener('ended', this.onTrackEnded);
  }

  /** Queue model audio for immediate gapless playback. */
  enqueue(pcm: Int16Array, sampleRate: number): void {
    if (!this.playback || pcm.length === 0) return;
    const samples = int16ToFloat32(pcm);
    this.playback.port.postMessage({ type: 'push', samples: samples.buffer, rate: sampleRate }, [samples.buffer]);
  }

  /** Tell the player no more audio is coming for this turn (plays short tails immediately). */
  endOfStream(): void {
    this.playback?.port.postMessage({ type: 'drain' });
  }

  /** Stop playback instantly (barge-in / interruption). */
  flush(): void {
    this.playback?.port.postMessage({ type: 'flush' });
  }

  /** Pause/resume microphone capture without releasing the device. */
  setCaptureEnabled(enabled: boolean): void {
    this.capture?.port.postMessage({ type: 'enable', value: enabled });
    this.stream?.getAudioTracks().forEach((track) => (track.enabled = enabled));
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.muted = muted;
    if (this.volumeNode && this.ctx) {
      this.volumeNode.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  /** Current RMS of the playback signal (0..1). */
  outputLevel(): number {
    return this.levelOf(this.outputAnalyser);
  }

  micLevel(): number {
    return this.levelOf(this.micAnalyser);
  }

  private levelOf(analyser: AnalyserNode | null): number {
    if (!analyser) return 0;
    if (!this.timeBuf || this.timeBuf.length !== analyser.fftSize) this.timeBuf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(this.timeBuf);
    let sum = 0;
    for (let i = 0; i < this.timeBuf.length; i++) sum += this.timeBuf[i] * this.timeBuf[i];
    return Math.sqrt(sum / this.timeBuf.length);
  }

  get deviceLabel(): string {
    return this.stream?.getAudioTracks()[0]?.label ?? '';
  }

  /** Releases the microphone and closes the audio context. */
  async stop(): Promise<void> {
    this.stream?.getTracks().forEach((track) => {
      track.removeEventListener('ended', this.onTrackEnded);
      track.stop();
    });
    this.stream = null;
    if (this.capture) this.capture.port.onmessage = null;
    if (this.playback) this.playback.port.onmessage = null;
    for (const node of [this.source, this.capture, this.sink, this.playback, this.outputAnalyser, this.micAnalyser, this.volumeNode]) {
      try {
        node?.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.source = null;
    this.capture = null;
    this.sink = null;
    this.playback = null;
    this.outputAnalyser = null;
    this.micAnalyser = null;
    this.volumeNode = null;
    const wasPlaying = this._playing;
    this._playing = false;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        await ctx.close();
      } catch {
        /* ignore */
      }
    }
    if (wasPlaying) this.events.onPlaybackEnd?.(true);
  }
}

let engine: AudioEngine | null = null;

/** Lazily created singleton (browser only). */
export function getAudioEngine(): AudioEngine {
  engine ??= new AudioEngine();
  return engine;
}
