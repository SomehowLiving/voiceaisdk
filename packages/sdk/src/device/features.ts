// Turns audio into the mel spectrograms that speech models take as input. 16 kHz mono throughout.

const RATE = 16000;
const BINS = 80;
const HOP = 160;

/** Spectra of real frames of `size` samples. Halves the frame while it can, then sums the rest directly. */
export class Fourier {
  readonly bins: number;
  readonly #size: number;
  readonly #cos: Float64Array;
  readonly #sin: Float64Array;
  readonly #re: Float64Array;
  readonly #im: Float64Array;

  constructor(size: number) {
    this.#size = size;
    this.bins = size / 2 + 1;
    this.#cos = Float64Array.from({ length: size }, (_, i) => Math.cos((2 * Math.PI * i) / size));
    this.#sin = Float64Array.from({ length: size }, (_, i) => -Math.sin((2 * Math.PI * i) / size));
    this.#re = new Float64Array(size * 2);
    this.#im = new Float64Array(size * 2);
  }

  /** The result is reused by the next call. */
  power(frame: Float64Array, out: Float64Array): void {
    this.#transform(frame, 0, 1, this.#size, 0);
    for (let k = 0; k < this.bins; k++) out[k] = this.#re[k] ** 2 + this.#im[k] ** 2;
  }

  /** The first `bins` values of the spectrum, or all `size` when `re` and `im` are that long. */
  spectrum(frame: Float64Array, re: Float64Array | Float32Array, im: Float64Array | Float32Array): void {
    this.#transform(frame, 0, 1, this.#size, 0);
    for (let k = 0; k < re.length; k++) {
      re[k] = this.#re[k];
      im[k] = this.#im[k];
    }
  }

  /** Writes the transform of every `step`-th sample to `at`, using the space after it. */
  #transform(x: Float64Array, from: number, step: number, n: number, at: number): void {
    const [re, im, cos, sin] = [this.#re, this.#im, this.#cos, this.#sin];
    if (n % 2) {
      for (let k = 0; k < n; k++) {
        let a = 0;
        let b = 0;
        for (let i = 0; i < n; i++) {
          const w = ((i * k) % n) * step;
          a += x[from + i * step] * cos[w];
          b += x[from + i * step] * sin[w];
        }
        re[at + k] = a;
        im[at + k] = b;
      }
      return;
    }
    const half = n / 2;
    this.#transform(x, from, step * 2, half, at);
    this.#transform(x, from + step, step * 2, half, at + half);
    for (let k = 0; k < half; k++) {
      const w = k * step;
      const a = re[at + half + k] * cos[w] - im[at + half + k] * sin[w];
      const b = re[at + half + k] * sin[w] + im[at + half + k] * cos[w];
      re[at + half + k] = re[at + k] - a;
      im[at + half + k] = im[at + k] - b;
      re[at + k] += a;
      im[at + k] += b;
    }
  }
}

type Filter = { from: number; weights: Float64Array };

/** Triangular filters spaced evenly on a mel scale. `area` gives each the same area instead of the same height. */
function filters(size: number, low: number, toMel: (hz: number) => number, toHz: (mel: number) => number, inMel: boolean, area: boolean): Filter[] {
  const [lowMel, highMel] = [toMel(low), toMel(RATE / 2)];
  const edges = Array.from({ length: BINS + 2 }, (_, i) => lowMel + ((highMel - lowMel) * i) / (BINS + 1));
  const points = inMel ? edges : edges.map(toHz);
  return Array.from({ length: BINS }, (_, m) => {
    const [left, center, right] = [points[m], points[m + 1], points[m + 2]];
    const all = Array.from({ length: size / 2 + 1 }, (_, k) => {
      const hz = (k * RATE) / size;
      const at = inMel ? toMel(hz) : hz;
      const weight = Math.max(0, Math.min((at - left) / (center - left), (right - at) / (right - center)));
      return area ? (weight * 2) / (right - left) : weight;
    });
    const from = Math.max(0, all.findIndex((w) => w > 0));
    let to = all.length;
    while (to > from + 1 && !all[to - 1]) to--;
    return { from, weights: Float64Array.from(all.slice(from, to)) };
  });
}

const once = <T>(make: () => T) => {
  let value: T | undefined;
  return () => (value ??= make());
};

const kaldi = once(() => {
  const mel = (hz: number) => 1127 * Math.log(1 + hz / 700);
  return {
    fourier: new Fourier(512),
    filters: filters(512, 20, mel, (m) => 700 * (Math.exp(m / 1127) - 1), true, false),
    window: Float64Array.from({ length: 400 }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / 399)),
  };
});

/** Kaldi-style log mel energies with their mean removed, as speaker models expect: `frames` rows of 80. */
export function speakerFeatures(pcm: Int16Array): { data: Float32Array; frames: number } {
  const { fourier, filters, window } = kaldi();
  const frames = pcm.length < 400 ? 0 : 1 + Math.floor((pcm.length - 400) / HOP);
  const data = new Float32Array(frames * BINS);
  const mean = new Float64Array(BINS);
  const frame = new Float64Array(512);
  const power = new Float64Array(fourier.bins);
  for (let f = 0; f < frames; f++) {
    let dc = 0;
    for (let i = 0; i < 400; i++) dc += pcm[f * HOP + i];
    dc /= 400;
    for (let i = 399; i >= 0; i--) {
      const now = pcm[f * HOP + i] - dc;
      const before = pcm[f * HOP + Math.max(0, i - 1)] - dc;
      frame[i] = (now - 0.97 * before) * window[i];
    }
    fourier.power(frame, power);
    for (let m = 0; m < BINS; m++) {
      const value = Math.log(Math.max(apply(filters[m], power), 1.1920929e-7));
      data[f * BINS + m] = value;
      mean[m] += value / frames;
    }
  }
  for (let i = 0; i < data.length; i++) data[i] -= mean[i % BINS];
  return { data, frames };
}

const whisper = once(() => {
  const knee = 1000;
  const mel = (hz: number) => (hz < knee ? (hz * 3) / 200 : 15 + (Math.log(hz / knee) * 27) / Math.log(6.4));
  const hz = (m: number) => (m < 15 ? (m * 200) / 3 : knee * Math.exp(((m - 15) * Math.log(6.4)) / 27));
  return {
    fourier: new Fourier(400),
    filters: filters(400, 0, mel, hz, false, true),
    window: Float64Array.from({ length: 400 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 400)),
  };
});

/** Whisper-style log mel spectrogram of the last `seconds` of audio, with silence in front of shorter audio: 80 rows. */
export function whisperFeatures(pcm: Int16Array, seconds: number): { data: Float32Array; frames: number } {
  const { fourier, filters, window } = whisper();
  const length = seconds * RATE;
  const audio = pcm.length > length ? pcm.subarray(pcm.length - length) : pcm;
  const lead = length - audio.length;
  let mean = 0;
  for (const s of audio) mean += s / 32768 / length;
  let variance = lead * mean ** 2;
  for (const s of audio) variance += (s / 32768 - mean) ** 2;
  const scale = 1 / Math.sqrt(variance / length + 1e-7);
  const at = (i: number) => {
    // The ends are mirrored, so that the first and last frames are full.
    const j = i < 0 ? -i : i >= length ? 2 * length - 2 - i : i;
    return ((j < lead ? 0 : audio[j - lead] / 32768) - mean) * scale;
  };
  const frames = length / HOP;
  const data = new Float32Array(BINS * frames);
  const frame = new Float64Array(400);
  const power = new Float64Array(fourier.bins);
  let top = -Infinity;
  for (let f = 0; f < frames; f++) {
    const start = f * HOP - 200;
    // Every frame of the silence in front is the same.
    if (f > 2 && start + 400 <= lead) {
      for (let m = 0; m < BINS; m++) data[m * frames + f] = data[m * frames + f - 1];
      continue;
    }
    for (let i = 0; i < 400; i++) frame[i] = at(start + i) * window[i];
    fourier.power(frame, power);
    for (let m = 0; m < BINS; m++) {
      const value = Math.log10(Math.max(apply(filters[m], power), 1e-10));
      data[m * frames + f] = value;
      if (value > top) top = value;
    }
  }
  for (let i = 0; i < data.length; i++) data[i] = (Math.max(data[i], top - 8) + 4) / 4;
  return { data, frames };
}

function apply({ from, weights }: Filter, power: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += weights[i] * power[from + i];
  return sum;
}
