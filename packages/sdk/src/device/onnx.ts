import { VoiceError } from "../errors.ts";
import { detectRuntime, importPeer, lazy, SerialQueue } from "./runtime.ts";
import type { OrtModule } from "./silero.ts";
import type { Isolated } from "./worker-host.ts";

export interface OnnxModelOptions {
  /** URL, file path or bytes of the ONNX model. */
  model?: string | Uint8Array | ArrayBuffer;
  /** Folder to keep the downloaded model in, on servers. Without it, every start of the program downloads the model again. */
  cacheDir?: string;
  /** Loads onnxruntime. Defaults to onnxruntime-node in Node and Bun, onnxruntime-web elsewhere. */
  load?: () => Promise<OrtModule>;
  executionProviders?: string[];
  /** Run in a separate process, so the model never holds up the call. Default true in Node, Bun and Deno. */
  worker?: boolean;
}

/** Runs a model with one input and one output. */
export type OnnxRun = (data: Float32Array, dims: number[]) => Promise<Float32Array>;

/** A model with one input and one output, loaded on first use. */
export function onnxModel(name: string, options: OnnxModelOptions & { model: string | Uint8Array | ArrayBuffer }): { run: OnnxRun; preload(): Promise<void> } {
  const runtime = detectRuntime();
  const server = runtime === "node" || runtime === "bun" || runtime === "deno";
  if (options.worker && (options.load || !server)) {
    throw new VoiceError("unsupported", { provider: name, message: options.load ? "worker: true cannot be combined with load" : "The worker option only applies to Node, Bun and Deno" });
  }
  if (options.cacheDir && !server) throw new VoiceError("unsupported", { provider: name, message: "cacheDir only applies to Node, Bun and Deno" });
  const packageName = server ? "onnxruntime-node" : "onnxruntime-web";
  const providers = options.executionProviders ?? (server ? ["cpu"] : ["wasm"]);
  const queue = new SerialQueue();
  const loaded = lazy<{ run: OnnxRun } & Partial<Isolated>>(async () => {
    const bytes = await loadModel(name, options.model, options.cacheDir);
    if (options.worker ?? (server && !options.load)) {
      const { isolatedOnnx } = await import("./worker-host.ts");
      return isolatedOnnx(name, bytes, providers);
    }
    let ort: OrtModule;
    try {
      ort = await (options.load ?? (() => importPeer<OrtModule>(packageName)))();
    } catch (cause) {
      throw new VoiceError("unsupported", { provider: name, cause, message: `Install ${packageName} to run this model` });
    }
    return { run: await createRun(ort, bytes, providers) };
  }, (model) => model.alive?.() ?? true);
  return {
    run: async (data, dims) => {
      const model = await loaded();
      return queue.run(() => model.run(data, dims));
    },
    preload: () => loaded().then(() => undefined),
  };
}

export async function createRun(ort: OrtModule, bytes: Uint8Array, executionProviders: string[]): Promise<OnnxRun> {
  const session = await ort.InferenceSession.create(bytes, { executionProviders, intraOpNumThreads: 1 });
  return async (data, dims) => {
    const outputs = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", data, dims) });
    return Float32Array.from(outputs[session.outputNames[0]].data as Float32Array);
  };
}

interface Files {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
}
const files = () => importPeer<Files>("node:fs/promises");

export async function loadModel(name: string, model: string | Uint8Array | ArrayBuffer, cacheDir?: string): Promise<Uint8Array> {
  if (typeof model !== "string") return model instanceof Uint8Array ? model : new Uint8Array(model);
  if (/^(https?:|blob:|data:)/.test(model)) {
    if (cacheDir) return cached(name, model, cacheDir);
    let response: Response;
    try {
      response = await fetch(model);
    } catch (cause) {
      throw new VoiceError("network", { provider: name, cause, message: `Could not download ${model}` });
    }
    if (!response.ok) throw new VoiceError("network", { provider: name, message: `HTTP ${response.status} for ${model}` });
    return new Uint8Array(await response.arrayBuffer());
  }
  // A file path, for server runtimes.
  return (await files()).readFile(model);
}

async function cached(name: string, url: string, cacheDir: string): Promise<Uint8Array> {
  const fs = await files();
  const path = `${cacheDir}/${new URL(url).pathname.split("/").pop()}`;
  try {
    return await fs.readFile(path);
  } catch {
    const bytes = await loadModel(name, url);
    await fs.mkdir(cacheDir, { recursive: true });
    // Moved into place, so a program that stops halfway does not leave half a model behind.
    const partial = `${path}.${Math.random().toString(36).slice(2)}.partial`;
    await fs.writeFile(partial, bytes);
    await fs.rename(partial, path);
    return bytes;
  }
}
