import { floatToPcm } from "../audio/pcm.ts";
import { resample } from "../audio/resample.ts";
import { VoiceError } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider, Voice } from "../types.ts";
import { hasWebGpu, importPeer, lazy, modelHost, type ModelProvider, SerialQueue } from "./runtime.ts";
import { isolatedKokoro, type Isolated } from "./worker-host.ts";

/** The part of kokoro-js the SDK uses. */
export interface KokoroModule {
  KokoroTTS: {
    from_pretrained(model: string, options?: { dtype?: string; device?: string; progress_callback?: (p: unknown) => void }): Promise<KokoroEngine>;
  };
}

export interface KokoroEngine {
  generate(text: string, options?: { voice?: string; speed?: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
  readonly voices?: Record<string, { name?: string; language?: string; gender?: string }>;
}

export interface KokoroOptions {
  model?: string;
  /** Default voice. Default `"af_heart"`. */
  voice?: string;
  /** Weight precision. Default `"q8"` on WASM and CPU, `"fp32"` on WebGPU. */
  dtype?: "fp32" | "fp16" | "q8" | "q4" | "q4f16";
  device?: "auto" | "webgpu" | "wasm" | "cpu";
  /**
   * Run the model in its own process, so computing never delays turn detection or interruptions. Default true in
   * Node, Bun and Deno, unless you pass `load`.
   */
  worker?: boolean;
  /** Folder for downloaded model files in Node, Bun and Deno. Defaults to a folder inside `node_modules`. */
  cacheDir?: string;
  /** Loads kokoro-js. In browser builds pass `() => import("kokoro-js")`. */
  load?: () => Promise<KokoroModule>;
  onProgress?: (progress: unknown) => void;
}

const VOICES = [
  "af_heart", "af_alloy", "af_aoede", "af_bella", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
];

/** Kokoro 82M text-to-speech through kokoro-js (Apache-2.0 weights), running on the device. 24 kHz output. */
export function kokoro(options: KokoroOptions = {}): ModelProvider {
  const { server, isolated } = modelHost("kokoro", options);
  if (options.cacheDir && !isolated) {
    throw new VoiceError("unsupported", { provider: "kokoro", message: "cacheDir needs the model process. Remove worker: false" });
  }
  const model = options.model ?? "onnx-community/Kokoro-82M-v1.0-ONNX";
  const load = options.load ?? (() => importPeer<KokoroModule>("kokoro-js"));
  const queue = new SerialQueue();

  const engine = lazy(async (): Promise<KokoroEngine & Partial<Isolated>> => {
    const device = options.device && options.device !== "auto" ? options.device : server ? "cpu" : (await hasWebGpu()) ? "webgpu" : "wasm";
    const dtype = options.dtype ?? (device === "webgpu" ? "fp32" : "q8");
    if (isolated) return isolatedKokoro("kokoro", { model, device, dtype, cacheDir: options.cacheDir }, options.onProgress);
    let module: KokoroModule;
    try {
      module = await load();
    } catch (cause) {
      throw new VoiceError("unsupported", { provider: "kokoro", cause, message: "Install kokoro-js to run Kokoro" });
    }
    try {
      return await module.KokoroTTS.from_pretrained(model, {
        dtype,
        device,
        ...(options.onProgress ? { progress_callback: options.onProgress } : {}),
      });
    } catch (cause) {
      throw new VoiceError("unsupported", { provider: "kokoro", cause, message: `Could not load Kokoro on ${device}` });
    }
  }, (loaded) => loaded.alive?.() ?? true);

  return createProvider({
    name: "kokoro",
    placement: server ? "server" : "device",
    capabilities: { voices: true },
    sampleRates: { output: [24000] },
    languages: ["en"],
    available() {
      if (!server && typeof WebAssembly !== "object") return "WebAssembly is not available";
      return true;
    },
    async speak(text, ctx) {
      const tts = await engine();
      const raw = await queue.run(() => tts.generate(text, { voice: ctx.voice ?? options.voice ?? "af_heart", speed: ctx.speed ?? 1 }), ctx.signal);
      return resample(floatToPcm(raw.audio), raw.sampling_rate, ctx.sampleRate);
    },
    async listVoices(): Promise<Voice[]> {
      let known: KokoroEngine["voices"];
      try {
        known = (await engine()).voices;
      } catch {
        known = undefined;
      }
      const ids = known ? Object.keys(known) : VOICES;
      return ids.map((id) => ({
        id,
        name: known?.[id]?.name ?? id.slice(3).replace(/^\w/, (c) => c.toUpperCase()),
        language: id.startsWith("b") ? "en-GB" : "en-US",
        gender: id[1] === "f" ? "female" : "male",
      }));
    },
    ext: {
      preload: () => engine().then(() => undefined),
    },
  });
}
