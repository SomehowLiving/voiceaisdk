import { VoiceError } from "../errors.ts";
import type { VoiceIsolator, VoiceIsolatorStream } from "../types.ts";
import { Fourier } from "./features.ts";
import { loadModel, type OnnxModelOptions } from "./onnx.ts";
import { importPeer, lazy, modelHost } from "./runtime.ts";
import type { OrtModule } from "./silero.ts";

/** The 8-bit model, at the version this code was tested with. */
export const ISOLATOR_MODEL_URL = "https://huggingface.co/Scicom-intl/voice-isolator-cpu/resolve/e5799ee4a33539658cc349a6d1b063694e382e87/int8";

export interface IsolatorOptions extends Omit<OnnxModelOptions, "model"> {
  /** Folder or URL that holds `config.json`, `step.onnx` and `enroll.onnx`. */
  model?: string;
}

export interface IsolatorFiles {
  config: Uint8Array;
  step: Uint8Array;
  enroll: Uint8Array;
}

/** How many 10 ms frames the model takes at once. Fewer cost more computing, more add delay. */
const MIN_FRAMES = 4;
const MAX_FRAMES = 8;

interface Config {
  win: number;
  hop: number;
  /** How many frames the model looks back on. */
  window: number;
  layers: number;
  heads: number;
  head_dim: number;
  rope_base: number;
  /** Stands for "no voice given". */
  null: number[];
  states: { name: string; shape: number[] }[];
}

type Tensor = { data: Float32Array };
type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, Tensor>>; outputNames: readonly string[] };

export interface LoadedIsolator {
  config: Config;
  step: Session;
  enroll: Session;
  tensor(data: Float32Array, dims: number[]): unknown;
}

/**
 * Removes other voices and noise, and keeps the caller, for `mainSpeaker.isolator`. The voice-isolator-cpu model by
 * Scicom (28 MB, Apache-2.0) through ONNX Runtime. On servers, every call gets a process of its own.
 */
export function isolator(options: IsolatorOptions = {}): VoiceIsolator & { preload(): Promise<void> } {
  const { server, isolated } = modelHost("isolator", { ...options, cacheDir: undefined });
  if (options.cacheDir && !server) throw new VoiceError("unsupported", { provider: "isolator", message: "cacheDir only applies to Node, Bun and Deno" });
  const packageName = server ? "onnxruntime-node" : "onnxruntime-web";
  const providers = options.executionProviders ?? (server ? ["cpu"] : ["wasm"]);
  const folder = (options.model ?? ISOLATOR_MODEL_URL).replace(/\/$/, "");
  const files = lazy<IsolatorFiles>(async () => {
    const file = (name: string) => loadModel("isolator", `${folder}/${name}`, options.cacheDir && `${options.cacheDir}/voice-isolator`);
    const [config, step, enroll] = await Promise.all([file("config.json"), file("step.onnx"), file("enroll.onnx")]);
    return { config, step, enroll };
  });
  if (isolated) {
    const start = async () => {
      const { isolatedIsolator } = await import("./worker-host.ts");
      return isolatedIsolator(await files(), providers);
    };
    /** Started ahead of the next call. */
    let spare: ReturnType<typeof start> | undefined;
    return {
      preload: async () => {
        const starting = (spare ??= start());
        await starting.catch((error) => {
          if (spare === starting) spare = undefined;
          throw error;
        });
      },
      open: async () => {
        const ready = await spare?.catch(() => undefined);
        if (!ready || !spare) return start();
        spare = undefined;
        return ready.alive() ? ready : start();
      },
    };
  }
  const loaded = lazy(async () => {
    let ort: OrtModule;
    try {
      ort = await (options.load ?? (() => importPeer<OrtModule>(packageName)))();
    } catch (cause) {
      throw new VoiceError("unsupported", { provider: "isolator", cause, message: `Install ${packageName} to run this model` });
    }
    return loadIsolator(ort, await files(), providers);
  });
  return {
    preload: () => loaded().then(() => undefined),
    open: async () => new IsolatorStream(await loaded()),
  };
}

export async function loadIsolator(ort: OrtModule, files: IsolatorFiles, executionProviders: string[]): Promise<LoadedIsolator> {
  const create = async (bytes: Uint8Array) => (await ort.InferenceSession.create(bytes, { executionProviders, intraOpNumThreads: 1 })) as unknown as Session;
  return {
    config: JSON.parse(new TextDecoder().decode(files.config)) as Config,
    step: await create(files.step),
    enroll: await create(files.enroll),
    tensor: (data, dims) => new ort.Tensor("float32", data, dims),
  };
}

/** The part of a square-root Hann window that analysis and synthesis each apply. */
const hann = (size: number) => Float64Array.from({ length: size }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)));

/** One call. The model itself keeps nothing between steps, so all it remembers is held here. */
export class IsolatorStream implements VoiceIsolatorStream {
  readonly #model: LoadedIsolator;
  readonly #fourier: Fourier;
  readonly #window: Float64Array;
  /** What each layer remembers of the last frames, as rings: keys, then values. */
  readonly #memory: Float32Array[];
  /** The frame in each slot of the rings. */
  readonly #slots: Int32Array;
  #states: Float32Array[];
  #voice: Float32Array;
  #enrolled = 0;
  #frame = 0;
  #waiting: Int16Array = new Int16Array(0);
  /** The samples that the next frame shares with the last one. */
  #before: Float32Array;
  #tail: Float64Array;

  constructor(model: LoadedIsolator) {
    const { win, hop, window, layers, heads, head_dim, states } = model.config;
    this.#model = model;
    this.#fourier = new Fourier(win);
    this.#window = hann(win);
    this.#memory = Array.from({ length: layers * 2 }, () => new Float32Array(heads * (window - 1) * head_dim));
    this.#slots = new Int32Array(window - 1).fill(-1);
    this.#states = states.map(({ shape }) => new Float32Array(shape.reduce((a, b) => a * b)));
    this.#voice = Float32Array.from(model.config.null);
    this.#before = new Float32Array(win - hop);
    this.#tail = new Float64Array(win - hop);
  }

  async enroll(sample: Int16Array | undefined): Promise<void> {
    const { config, enroll, tensor } = this.#model;
    const turn = ++this.#enrolled;
    if (!sample) {
      this.#voice = Float32Array.from(config.null);
      return;
    }
    const { win, hop } = config;
    const frames = Math.ceil(sample.length / hop) + 1;
    const bins = this.#fourier.bins;
    const loudness = new Float32Array(frames * bins);
    const frame = new Float64Array(win);
    const power = new Float64Array(bins);
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < win; i++) frame[i] = ((sample[(f - 1) * hop + i] ?? 0) / 32768) * this.#window[i];
      this.#fourier.power(frame, power);
      for (let k = 0; k < bins; k++) loudness[f * bins + k] = Math.log(power[k] + 1e-8);
    }
    const whole = Math.max(1, Math.floor(sample.length / hop));
    const mask = Float32Array.from({ length: frames }, (_, f) => (f < whole ? 1 : 0));
    const outputs = await enroll.run({ logpow: tensor(loudness, [1, frames, bins]), mask: tensor(mask, [1, frames]) });
    // A later one may have been quicker.
    if (turn === this.#enrolled) this.#voice = Float32Array.from(outputs[enroll.outputNames[0]].data);
  }

  async process(pcm: Int16Array): Promise<Int16Array> {
    const { hop } = this.#model.config;
    const all = new Int16Array(this.#waiting.length + pcm.length);
    all.set(this.#waiting);
    all.set(pcm, this.#waiting.length);
    const ready = Math.floor(all.length / hop);
    const whole = ready < MIN_FRAMES ? 0 : ready;
    this.#waiting = all.slice(whole * hop);
    const out = new Int16Array(whole * hop);
    for (let f = 0; f < whole; f += MAX_FRAMES) {
      const frames = Math.min(MAX_FRAMES, whole - f);
      out.set(await this.#step(all.subarray(f * hop, (f + frames) * hop), frames), f * hop);
    }
    return out;
  }

  async #step(pcm: Int16Array, frames: number): Promise<Int16Array> {
    const { config, step, tensor } = this.#model;
    const { win, hop, window, layers, heads, head_dim, rope_base } = config;
    const [bins, kept, back] = [this.#fourier.bins, window - 1, win - hop];
    const input = new Float32Array(back + pcm.length);
    input.set(this.#before);
    for (let i = 0; i < pcm.length; i++) input[back + i] = pcm[i] / 32768;
    this.#before = input.slice(input.length - back);

    const re = new Float32Array(frames * bins);
    const im = new Float32Array(frames * bins);
    const cos = new Float32Array((frames * head_dim) / 2);
    const sin = new Float32Array((frames * head_dim) / 2);
    const bias = new Float32Array(frames * (kept + frames));
    const frame = new Float64Array(win);
    for (let f = 0; f < frames; f++) {
      const at = this.#frame + f;
      for (let i = 0; i < win; i++) frame[i] = input[f * hop + i] * this.#window[i];
      this.#fourier.spectrum(frame, re.subarray(f * bins, (f + 1) * bins), im.subarray(f * bins, (f + 1) * bins));
      for (let i = 0; i < head_dim / 2; i++) {
        const angle = (at * rope_base ** ((-2 * i) / head_dim)) % (2 * Math.PI);
        cos[(f * head_dim) / 2 + i] = Math.cos(angle);
        sin[(f * head_dim) / 2 + i] = Math.sin(angle);
      }
      // Each frame sees the ones before it, as far back as the window goes.
      const row = f * (kept + frames);
      for (let s = 0; s < kept; s++) if (this.#slots[s] < 0 || this.#slots[s] <= at - window) bias[row + s] = -1e9;
      for (let later = f + 1; later < frames; later++) bias[row + kept + later] = -1e9;
    }
    const feeds: Record<string, unknown> = {
      re: tensor(re, [1, frames, bins]),
      im: tensor(im, [1, frames, bins]),
      emb: tensor(this.#voice, [1, this.#voice.length]),
      cos: tensor(cos, [frames, head_dim / 2]),
      sin: tensor(sin, [frames, head_dim / 2]),
      bias: tensor(bias, [1, 1, frames, kept + frames]),
    };
    for (let l = 0; l < layers; l++) {
      feeds[`k${l}`] = tensor(this.#memory[l * 2], [1, heads, kept, head_dim]);
      feeds[`v${l}`] = tensor(this.#memory[l * 2 + 1], [1, heads, kept, head_dim]);
    }
    config.states.forEach(({ name, shape }, i) => (feeds[name] = tensor(this.#states[i], shape)));

    const outputs = await step.run(feeds);
    const data = (i: number) => outputs[step.outputNames[i]].data;
    const [outRe, outIm, keys, values] = [data(0), data(1), data(2), data(3)];
    this.#states = config.states.map((_, i) => Float32Array.from(data(4 + i)));
    for (let f = 0; f < frames; f++) {
      const slot = (this.#frame + f) % kept;
      this.#slots[slot] = this.#frame + f;
      for (let l = 0; l < layers; l++) {
        for (let h = 0; h < heads; h++) {
          const from = ((l * heads + h) * frames + f) * head_dim;
          const to = (h * kept + slot) * head_dim;
          this.#memory[l * 2].set(keys.subarray(from, from + head_dim), to);
          this.#memory[l * 2 + 1].set(values.subarray(from, from + head_dim), to);
        }
      }
    }
    this.#frame += frames;

    const sound = new Float64Array(back + frames * hop);
    sound.set(this.#tail);
    for (let f = 0; f < frames; f++) this.#overlap(outRe.subarray(f * bins, (f + 1) * bins), outIm.subarray(f * bins, (f + 1) * bins), sound, f * hop);
    this.#tail = sound.slice(frames * hop);
    return Int16Array.from(sound.subarray(0, frames * hop), (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
  }

  /** Adds the sound of one spectrum to `out`. The windows of frames that overlap add up to one. */
  #overlap(re: Float32Array, im: Float32Array, out: Float64Array, at: number): void {
    const { win } = this.#model.config;
    // The spectrum of a real signal mirrors itself, so two transforms of real numbers undo it.
    const mirrored = (half: Float32Array, sign: number) => Float64Array.from({ length: win }, (_, k) => (k <= win / 2 ? half[k] : sign * half[win - k]));
    const oddIm = mirrored(im, -1);
    // A real signal has no imaginary part here.
    oddIm[0] = oddIm[win / 2] = 0;
    const [a, b, c, d] = Array.from({ length: 4 }, () => new Float64Array(win));
    this.#fourier.spectrum(mirrored(re, 1), a, b);
    this.#fourier.spectrum(oddIm, c, d);
    for (let i = 0; i < win; i++) out[at + i] += ((a[i] + d[i]) / win) * this.#window[i];
  }
}
