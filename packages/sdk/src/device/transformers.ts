import { pcmToFloat } from "../audio/pcm.ts";
import { splitAtPauses } from "../audio/split.ts";
import { VoiceError } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider } from "../types.ts";
import { hasWebGpu, importPeer, lazy, modelHost, type ModelProvider, SerialQueue } from "./runtime.ts";
import { isolatedPipeline, type Isolated } from "./worker-host.ts";

/** A clip that never gets louder than this (-60 dBFS) is silence, which Whisper answers with invented words such as "you". */
const SILENCE_PEAK = 0.001;

/** The part of @huggingface/transformers the SDK uses. */
export interface TransformersModule {
  env?: { cacheDir?: string | null };
  pipeline(
    task: "automatic-speech-recognition",
    model: string,
    options?: { device?: string; dtype?: unknown; progress_callback?: (progress: unknown) => void },
  ): Promise<AsrPipeline>;
}

export type AsrPipeline = ((
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text: string } | { text: string }[]>) & { dispose?: () => Promise<void> };

export interface SpeechModelOptions {
  /** A Hugging Face model id with ONNX weights. */
  model?: string;
  /** `"auto"` (default) picks WebGPU when an adapter is available, then WASM (CPU in Node). */
  device?: "auto" | "webgpu" | "wasm" | "cpu";
  /** Weight precision, passed to Transformers.js. */
  dtype?: unknown;
  /**
   * Run the model in its own process, so computing never delays turn detection or interruptions. Default true in
   * Node, Bun and Deno, unless you pass `load`.
   */
  worker?: boolean;
  /** Folder for downloaded model files in Node, Bun and Deno. Defaults to a folder inside `node_modules`. */
  cacheDir?: string;
  /** Loads @huggingface/transformers. In browser builds pass `() => import("@huggingface/transformers")`. */
  load?: () => Promise<TransformersModule>;
  /** Download progress for the model files. */
  onProgress?: (progress: unknown) => void;
}

function speechModel(name: string, defaults: { model: string; languages?: string[]; multilingual: boolean; maxMs: number }) {
  return (options: SpeechModelOptions = {}): ModelProvider => {
    const { server, isolated } = modelHost(name, options);
    const load = options.load ?? (() => importPeer<TransformersModule>("@huggingface/transformers"));
    const queue = new SerialQueue();
    const modelId = options.model ?? defaults.model;

    const pipe = lazy(async (): Promise<AsrPipeline & Partial<Isolated>> => {
      const device = options.device && options.device !== "auto" ? options.device : server ? "cpu" : (await hasWebGpu()) ? "webgpu" : "wasm";
      if (isolated) return isolatedPipeline(name, { model: modelId, device, dtype: options.dtype, cacheDir: options.cacheDir }, options.onProgress);
      let transformers: TransformersModule;
      try {
        transformers = await load();
      } catch (cause) {
        throw new VoiceError("unsupported", { provider: name, cause, message: "Install @huggingface/transformers to run this model" });
      }
      if (options.cacheDir && transformers.env) transformers.env.cacheDir = options.cacheDir;
      try {
        return await transformers.pipeline("automatic-speech-recognition", modelId, {
          device,
          ...(options.dtype !== undefined ? { dtype: options.dtype } : {}),
          ...(options.onProgress ? { progress_callback: options.onProgress } : {}),
        });
      } catch (cause) {
        throw new VoiceError("unsupported", { provider: name, cause, message: `Could not load ${modelId} on ${device}` });
      }
    }, (engine) => engine.alive?.() ?? true);

    return createProvider({
      name,
      placement: server ? "server" : "device",
      capabilities: {},
      sampleRates: { input: [16000] },
      languages: defaults.languages,
      available() {
        if (!server && typeof WebAssembly !== "object") return "WebAssembly is not available";
        return true;
      },
      async transcribe(audio, ctx) {
        ctx.signal.throwIfAborted();
        const options = defaults.multilingual && ctx.language ? { language: ctx.language, task: "transcribe" } : {};
        const texts: string[] = [];
        // The models drop whatever comes after their window without an error, so longer audio goes in pieces.
        for (const samples of splitAtPauses(pcmToFloat(audio), ctx.sampleRate, defaults.maxMs)) {
          if (!samples.some((s) => Math.abs(s) > SILENCE_PEAK)) continue;
          const asr = await pipe();
          const result = await queue.run(() => asr(samples, options), ctx.signal);
          texts.push((Array.isArray(result) ? result[0] : result)?.text?.trim() ?? "");
        }
        return { text: texts.filter(Boolean).join(" ") };
      },
      ext: {
        preload: () => pipe().then(() => undefined),
      },
    });
  };
}

/**
 * Whisper through Transformers.js. Multilingual by default (`onnx-community/whisper-base`). Set the session's
 * `language` for anything but English: Transformers.js assumes English when none is given.
 */
export const whisper = speechModel("whisper", { model: "onnx-community/whisper-base", multilingual: true, maxMs: 28_000 });

/** Moonshine through Transformers.js: English only, built for short live utterances. */
export const moonshine = speechModel("moonshine", {
  model: "onnx-community/moonshine-base-ONNX",
  languages: ["en"],
  multilingual: false,
  maxMs: 20_000,
});
