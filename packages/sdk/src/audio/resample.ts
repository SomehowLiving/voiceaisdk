/**
 * Streaming sample-rate converter for PCM16 mono. Uses linear interpolation, with a windowed-sinc
 * low-pass filter in front when downsampling so speech above the new Nyquist frequency does not alias.
 * Feeding audio in chunks gives exactly the same output as feeding it all at once.
 */
export class Resampler {
  readonly from: number;
  readonly to: number;
  readonly #step: number;
  readonly #taps: Float32Array | undefined;
  #history: Float32Array;
  #carry: number | undefined;
  #position = 0;

  constructor(from: number, to: number) {
    if (!(from > 0 && to > 0)) throw new RangeError(`Invalid sample rates ${from} → ${to}`);
    this.from = from;
    this.to = to;
    this.#step = from / to;
    this.#taps = to < from ? lowPass(0.45 * (to / from), 31) : undefined;
    this.#history = new Float32Array(this.#taps ? this.#taps.length - 1 : 0);
  }

  get passthrough(): boolean {
    return this.from === this.to;
  }

  process(input: Int16Array): Int16Array {
    if (this.passthrough) return input;
    if (!input.length) return new Int16Array(0);
    const filtered = this.#filter(input);
    const hasCarry = this.#carry !== undefined;
    const buffer = new Float32Array(filtered.length + (hasCarry ? 1 : 0));
    if (hasCarry) buffer[0] = this.#carry!;
    buffer.set(filtered, hasCarry ? 1 : 0);

    const out: number[] = [];
    let t = this.#position;
    const last = buffer.length - 1;
    while (t < last) {
      const i = Math.floor(t);
      const frac = t - i;
      out.push(buffer[i] + (buffer[i + 1] - buffer[i]) * frac);
      t += this.#step;
    }
    this.#carry = buffer[last];
    this.#position = t - last;

    const result = new Int16Array(out.length);
    for (let k = 0; k < out.length; k++) result[k] = Math.max(-32768, Math.min(32767, Math.round(out[k])));
    return result;
  }

  reset(): void {
    this.#history.fill(0);
    this.#carry = undefined;
    this.#position = 0;
  }

  #filter(input: Int16Array): Float32Array {
    const taps = this.#taps;
    if (!taps) return Float32Array.from(input);
    const n = taps.length;
    const hist = this.#history;
    const padded = new Float32Array(hist.length + input.length);
    padded.set(hist);
    for (let i = 0; i < input.length; i++) padded[hist.length + i] = input[i];
    const out = new Float32Array(input.length);
    for (let i = 0; i < input.length; i++) {
      let acc = 0;
      for (let k = 0; k < n; k++) acc += padded[i + k] * taps[n - 1 - k];
      out[i] = acc;
    }
    this.#history = padded.slice(padded.length - hist.length);
    return out;
  }
}

/** One-shot conversion. */
export function resample(input: Int16Array, from: number, to: number): Int16Array {
  if (from === to) return input;
  return new Resampler(from, to).process(input);
}

function lowPass(cutoff: number, length: number): Float32Array {
  const taps = new Float32Array(length);
  const middle = (length - 1) / 2;
  let sum = 0;
  for (let n = 0; n < length; n++) {
    const x = n - middle;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const hamming = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (length - 1));
    taps[n] = sinc * hamming;
    sum += taps[n];
  }
  for (let n = 0; n < length; n++) taps[n] /= sum;
  return taps;
}
