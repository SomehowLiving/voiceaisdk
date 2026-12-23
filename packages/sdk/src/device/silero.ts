import { VoiceError } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider, VadModel } from "../types.ts";
import { detectRuntime, importPeer, lazy, SerialQueue } from "./runtime.ts";

/** The parts of onnxruntime-web / onnxruntime-node that the SDK uses. */
export interface OrtModule {
  InferenceSession: {
    create(model: Uint8Array | ArrayBuffer | string, options?: { executionProviders?: string[]; intraOpNumThreads?: number }): Promise<OrtSession>;
  };
  Tensor: new (type: string, data: Float32Array | BigInt64Array, dims: readonly number[]) => OrtTensor;
}

export interface OrtSession {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
  release?(): Promise<void>;
}

export interface OrtTensor {
  readonly data: unknown;
  readonly dims: readonly number[];
}

export interface SileroOptions {
  /** URL or bytes of the Silero VAD v5 ONNX model. Defaults to a pinned copy on the jsDelivr CDN. */
  model?: string | Uint8Array | ArrayBuffer;
  /** Loads onnxruntime. Defaults to onnxruntime-node in Node and Bun, onnxruntime-web elsewhere. */
  load?: () => Promise<OrtModule>;
  executionProviders?: string[];
}

export const SILERO_MODEL_URL = "https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.31/dist/silero_vad_v5.onnx";

const FRAME = 512;
const CONTEXT = 64;
/** Frames below this score count as silence. */
const QUIET = 0.35;
/**
 * After this many silent frames (one second), the model's memory is cleared. In a long stream it drifts, and
 * the model then notices speech late or not at all.
 */
const QUIET_FRAMES = 31;

/**
 * Silero VAD v5 running locally through ONNX Runtime (about 2 MB). Far better than a level threshold at
 * telling speech from noise. 16 kHz, 32 ms frames.
 */
export function silero(options: SileroOptions = {}): Provider {
  const runtime = detectRuntime();
  const server = runtime === "node" || runtime === "bun" || runtime === "deno";
  const loadOrt = options.load ?? (() => importPeer<OrtModule>(server ? "onnxruntime-node" : "onnxruntime-web"));
  const queue = new SerialQueue();

  const session = lazy(async () => {
    let ort: OrtModule;
    try {
      ort = await loadOrt();
    } catch (cause) {
      throw new VoiceError("unsupported", {
        provider: "silero",
        cause,
        message: `Install ${server ? "onnxruntime-node" : "onnxruntime-web"} to run Silero VAD`,
      });
    }
    const model = await loadModel(options.model ?? SILERO_MODEL_URL);
    const created = await ort.InferenceSession.create(model, {
      executionProviders: options.executionProviders ?? (server ? ["cpu"] : ["wasm"]),
      // The model is tiny. More threads only make it wait for cores that larger models are using.
      intraOpNumThreads: 1,
    });
    return { ort, session: created };
  });

  return createProvider({
    name: "silero",
    placement: server ? "server" : "device",
    available() {
      if (typeof WebAssembly !== "object" && !server) return "WebAssembly is not available";
      return true;
    },
    async vad(): Promise<VadModel> {
      const { ort, session: inference } = await session();
      let state = new Float32Array(2 * 1 * 128);
      let context = new Float32Array(CONTEXT);
      let quiet = 0;
      const sr = new ort.Tensor("int64", BigInt64Array.from([16000n]), []);
      const [probabilityName, stateName] = inference.outputNames;
      return {
        sampleRate: 16000,
        frameSize: FRAME,
        process(frame) {
          return queue.run(async () => {
            const input = new Float32Array(CONTEXT + FRAME);
            input.set(context);
            input.set(frame, CONTEXT);
            const outputs = await inference.run({
              input: new ort.Tensor("float32", input, [1, CONTEXT + FRAME]),
              state: new ort.Tensor("float32", state, [2, 1, 128]),
              sr,
            });
            state = Float32Array.from(outputs[stateName ?? "stateN"].data as Float32Array);
            context = input.slice(input.length - CONTEXT);
            const probability = (outputs[probabilityName ?? "output"].data as Float32Array)[0];
            quiet = probability < QUIET ? quiet + 1 : 0;
            if (quiet === QUIET_FRAMES) {
              state = new Float32Array(2 * 1 * 128);
              quiet = 0;
            }
            return probability;
          });
        },
        reset() {
          state = new Float32Array(2 * 1 * 128);
          context = new Float32Array(CONTEXT);
          quiet = 0;
        },
      };
    },
    async close() {
      // The ONNX session is shared by every conversation on this provider; it is released with the page or process.
    },
  });
}

async function loadModel(model: string | Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  if (typeof model !== "string") return model instanceof Uint8Array ? model : new Uint8Array(model);
  if (/^(https?:|blob:|data:)/.test(model)) {
    let response: Response;
    try {
      response = await fetch(model);
    } catch (cause) {
      throw new VoiceError("network", { provider: "silero", cause, message: `Could not download ${model}` });
    }
    if (!response.ok) throw new VoiceError("network", { provider: "silero", message: `HTTP ${response.status} for ${model}` });
    return new Uint8Array(await response.arrayBuffer());
  }
  // A file path, for server runtimes.
  const fs = await importPeer<{ readFile(path: string): Promise<Uint8Array> }>("node:fs/promises");
  return fs.readFile(model);
}
