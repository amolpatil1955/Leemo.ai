/* global sampleRate, AudioWorkletProcessor, registerProcessor */
/**
 * Streaming playback worklet.
 *
 * Accepts Float32 chunks at any source rate and plays them back-to-back,
 * resampling with linear interpolation. It reports real playback edges:
 *   { type: 'started' } when audible output begins,
 *   { type: 'ended' }   after the queue has been empty for `endHoldMs`
 *                       (or immediately after a flush).
 * `flush` drops everything instantly (used for barge-in / interruptions).
 */
class PlaybackProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.queue = [];
    this.current = null;
    this.pos = 0;
    this.buffered = 0; // output-rate samples waiting in the queue
    this.playing = false;
    this.primed = false;
    this.startThreshold = Math.round(((opts.startMs || 60) / 1000) * sampleRate);
    this.endHold = Math.round(((opts.endHoldMs || 220) / 1000) * sampleRate);
    this.emptyFor = 0;
    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'push') {
        const samples = new Float32Array(msg.samples);
        if (samples.length === 0) return;
        const step = msg.rate / sampleRate;
        this.queue.push({ samples, step });
        this.buffered += samples.length / step;
      } else if (msg.type === 'flush') {
        this.queue = [];
        this.current = null;
        this.pos = 0;
        this.buffered = 0;
        this.primed = false;
        this.emptyFor = 0;
        if (this.playing) {
          this.playing = false;
          this.port.postMessage({ type: 'ended', flushed: true });
        }
      } else if (msg.type === 'drain') {
        // Producer signalled end of stream: start even if below threshold.
        this.primed = this.primed || this.queue.length > 0 || this.current !== null;
      }
    };
  }

  next() {
    this.current = this.queue.shift() || null;
    this.pos = 0;
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    if (!this.primed && this.buffered >= this.startThreshold) this.primed = true;

    let written = 0;
    if (this.primed) {
      while (written < out.length) {
        if (!this.current) {
          this.next();
          if (!this.current) break;
        }
        const { samples, step } = this.current;
        const last = samples.length - 1;
        while (written < out.length && this.pos <= last) {
          const i = Math.floor(this.pos);
          const frac = this.pos - i;
          const a = samples[i];
          const b = i < last ? samples[i + 1] : a;
          out[written++] = a + (b - a) * frac;
          this.pos += step;
          this.buffered -= 1;
        }
        if (this.pos > last) this.current = null;
      }
    }
    for (let i = written; i < out.length; i++) out[i] = 0;
    if (this.buffered < 0) this.buffered = 0;

    if (written > 0) {
      this.emptyFor = 0;
      if (!this.playing) {
        this.playing = true;
        this.port.postMessage({ type: 'started' });
      }
    } else if (this.playing) {
      this.emptyFor += out.length;
      if (this.emptyFor >= this.endHold) {
        this.playing = false;
        this.primed = false;
        this.port.postMessage({ type: 'ended', flushed: false });
      }
    }
    return true;
  }
}

registerProcessor('leemo-playback', PlaybackProcessor);
