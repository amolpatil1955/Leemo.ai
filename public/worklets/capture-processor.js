/* global sampleRate, AudioWorkletProcessor, registerProcessor */
/**
 * Microphone capture worklet.
 *
 * Downmixes to mono, resamples from the context rate to `targetRate`
 * (box-filter decimation, which doubles as a cheap anti-alias low-pass),
 * and posts fixed-size PCM16 frames plus their RMS level to the main thread.
 * The frame buffer is transferred, never copied.
 */
class CaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetRate || 16000;
    this.frameSize = Math.max(128, Math.round((this.targetRate * (opts.frameMs || 32)) / 1000));
    this.ratio = sampleRate / this.targetRate;
    this.frame = new Float32Array(this.frameSize);
    this.index = 0;
    this.phase = 0;
    this.acc = 0;
    this.count = 0;
    this.last = 0;
    this.enabled = true;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'enable') this.enabled = !!event.data.value;
    };
  }

  pushSample(value) {
    this.frame[this.index++] = value;
    if (this.index < this.frameSize) return;
    const pcm = new Int16Array(this.frameSize);
    let sum = 0;
    for (let i = 0; i < this.frameSize; i++) {
      const s = Math.max(-1, Math.min(1, this.frame[i]));
      sum += s * s;
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    this.index = 0;
    this.port.postMessage({ pcm: pcm.buffer, rms: Math.sqrt(sum / this.frameSize) }, [pcm.buffer]);
  }

  process(inputs) {
    const input = inputs[0];
    if (!this.enabled || !input || input.length === 0 || !input[0]) return true;
    const channels = input.length;
    const length = input[0].length;
    for (let i = 0; i < length; i++) {
      let v = input[0][i];
      if (channels > 1) {
        for (let c = 1; c < channels; c++) v += input[c][i];
        v /= channels;
      }
      this.acc += v;
      this.count++;
      this.phase += 1;
      while (this.phase >= this.ratio) {
        this.phase -= this.ratio;
        const out = this.count > 0 ? this.acc / this.count : this.last;
        this.last = out;
        this.acc = 0;
        this.count = 0;
        this.pushSample(out);
      }
    }
    return true;
  }
}

registerProcessor('leemo-capture', CaptureProcessor);
