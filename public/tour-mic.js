// Turns the microphone into 16-bit PCM, a tenth of a second at a time, for the live tour.
// The AudioContext that loads this runs at 16 kHz, so no resampling is needed here.
class TourMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(sampleRate / 10);
    this.filled = 0;
  }

  process(inputs) {
    for (const sample of inputs[0][0] ?? []) {
      this.samples[this.filled++] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
      if (this.filled === this.samples.length) {
        this.port.postMessage(this.samples.slice().buffer);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("tour-mic", TourMic);
