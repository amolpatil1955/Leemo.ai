/* global sampleRate, AudioWorkletProcessor, registerProcessor */
/**
 * Streaming voice playback worklet.
 *
 * - Ring buffer of source-rate samples (model audio is 24 kHz).
 * - Windowed-sinc (Lanczos, a = 4) resampling to the device rate with a
 *   precomputed polyphase kernel: clear, un-muffled voice without aliasing.
 * - Jitter buffer: playback starts once `startMs` is buffered and re-buffers
 *   after an underrun instead of crackling.
 * - Short gain ramps on start, underrun, end and flush so nothing clicks.
 *
 * Messages in:  { type: 'push', samples: ArrayBuffer(Float32), rate }
 *               { type: 'drain' }  end of the current reply: play the tail
 *               { type: 'flush' }  stop now (barge-in)
 * Messages out: { type: 'started' } / { type: 'ended', flushed }
 */
const A = 4; // Lanczos lobes
const PHASES = 256;
const TAPS = 2 * A;

function buildKernel() {
  const table = new Float32Array((PHASES + 1) * TAPS);
  for (let p = 0; p <= PHASES; p++) {
    const frac = p / PHASES;
    let sum = 0;
    for (let t = 0; t < TAPS; t++) {
      const x = frac - (t - A + 1);
      let w;
      if (Math.abs(x) < 1e-9) w = 1;
      else if (Math.abs(x) >= A) w = 0;
      else w = (A * Math.sin(Math.PI * x) * Math.sin((Math.PI * x) / A)) / (Math.PI * Math.PI * x * x);
      table[p * TAPS + t] = w;
      sum += w;
    }
    for (let t = 0; t < TAPS; t++) table[p * TAPS + t] /= sum; // unity gain
  }
  return table;
}

class PlaybackProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.size = 1 << 21; // ~87 s at 24 kHz
    this.mask = this.size - 1;
    this.buf = new Float32Array(this.size);
    this.write = 0; // absolute source samples written
    this.read = 0; // absolute (fractional) read position
    this.srcRate = 24000;
    this.step = this.srcRate / sampleRate;
    this.kernel = buildKernel();
    this.startMs = opts.startMs || 120;
    this.rebufferMs = opts.rebufferMs || 80;
    this.endHold = Math.round(((opts.endHoldMs || 220) / 1000) * sampleRate);
    this.fadeStep = 1 / (0.004 * sampleRate);
    this.gain = 0;
    this.last = 0;
    this.primed = false;
    this.rebuffering = false;
    this.draining = false;
    this.playing = false;
    this.emptyFor = 0;
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  available() {
    return this.write - this.read;
  }

  onMessage(msg) {
    if (!msg) return;
    if (msg.type === 'push') {
      let samples = new Float32Array(msg.samples);
      if (!samples.length) return;
      if (msg.rate !== this.srcRate) {
        if (this.available() <= A) {
          // New stream at a different rate: adopt it.
          this.read = this.write;
          this.srcRate = msg.rate;
          this.step = this.srcRate / sampleRate;
        } else {
          samples = this.convert(samples, msg.rate, this.srcRate);
        }
      }
      for (let i = 0; i < samples.length; i++) this.buf[(this.write + i) & this.mask] = samples[i];
      this.write += samples.length;
      if (this.write - this.read > this.size - TAPS) this.read = this.write - this.size + TAPS;
      this.draining = false;
    } else if (msg.type === 'drain') {
      this.draining = true;
    } else if (msg.type === 'flush') {
      this.read = this.write;
      this.primed = false;
      this.rebuffering = false;
      this.draining = false;
      this.emptyFor = 0;
      if (this.playing) {
        this.playing = false;
        this.port.postMessage({ type: 'ended', flushed: true });
      }
    }
  }

  /** Rare path: chunk at a different rate mid-stream (linear is fine here). */
  convert(input, from, to) {
    const n = Math.max(1, Math.round((input.length * to) / from));
    const out = new Float32Array(n);
    const ratio = from / to;
    for (let i = 0; i < n; i++) {
      const p = i * ratio;
      const k = Math.floor(p);
      const f = p - k;
      const a = input[Math.min(k, input.length - 1)];
      const b = input[Math.min(k + 1, input.length - 1)];
      out[i] = a + (b - a) * f;
    }
    return out;
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;

    const avail = this.available();
    const threshold = ((this.rebuffering ? this.rebufferMs : this.startMs) / 1000) * this.srcRate;
    if (!this.primed && avail > 0 && (avail >= threshold || this.draining)) {
      this.primed = true;
      this.rebuffering = false;
    }

    let produced = false;
    const kernel = this.kernel;
    for (let i = 0; i < out.length; i++) {
      const base = Math.floor(this.read);
      // Need A samples of lookahead, unless the stream has ended (then pad with silence).
      const ready = this.primed && (base + A < this.write || (this.draining && base < this.write));
      let target = 0;
      if (ready) {
        const phase = Math.round((this.read - base) * PHASES) * TAPS;
        let acc = 0;
        for (let t = 0; t < TAPS; t++) {
          const idx = base + t - A + 1;
          if (idx < 0 || idx >= this.write) continue;
          acc += this.buf[idx & this.mask] * kernel[phase + t];
        }
        this.last = acc;
        this.read += this.step;
        target = 1;
        produced = true;
      } else if (this.primed && !this.draining) {
        // Underrun mid-reply: fade out and wait for a small buffer again.
        this.primed = false;
        this.rebuffering = true;
      }
      if (this.gain < target) this.gain = Math.min(target, this.gain + this.fadeStep);
      else if (this.gain > target) this.gain = Math.max(target, this.gain - this.fadeStep);
      out[i] = this.last * this.gain;
      if (!ready && this.gain === 0) this.last = 0;
    }
    if (this.read > this.write) this.read = this.write;

    if (produced) {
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
        this.rebuffering = false;
        this.port.postMessage({ type: 'ended', flushed: false });
      }
    }
    return true;
  }
}

registerProcessor('leemo-playback', PlaybackProcessor);
