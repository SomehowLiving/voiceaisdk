import type { ChildProcess } from "node:child_process";
import { VoiceError } from "../errors.ts";
import type { VoiceIsolatorStream } from "../types.ts";
import type { IsolatorFiles } from "./isolator.ts";
import type { KokoroEngine } from "./kokoro.ts";
import type { OnnxRun } from "./onnx.ts";
import { importPeer } from "./runtime.ts";
import type { AsrPipeline } from "./transformers.ts";

export interface WorkerSpec {
  kind: "asr" | "tts" | "onnx" | "isolator";
  model: string;
  device: string;
  /** The model itself, for `onnx`. */
  bytes?: Uint8Array;
  /** The model itself, for `isolator`. */
  files?: IsolatorFiles;
  dtype?: unknown;
  cacheDir?: string;
  progress: boolean;
  /** Module specifiers to load instead of the real packages, for the SDK's own tests. */
  modules?: { transformers?: string; kokoro?: string; onnx?: string };
}

type Operation =
  | { op: "load"; spec: WorkerSpec }
  | { op: "asr"; audio: Float32Array; options?: Record<string, unknown> }
  | { op: "onnx"; data: Float32Array; dims: number[] }
  | { op: "isolate"; pcm: Int16Array }
  | { op: "enroll"; sample?: Int16Array }
  | { op: "tts"; text: string; options?: { voice?: string; speed?: number } };

export type WorkerRequest = { id: number } & Operation;

export type WorkerReply =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; message: string; missing: boolean }
  | { progress: unknown };

/** A model that lives in another process. `alive` turns false if the process dies, so the next use can start a new one. */
export interface Isolated {
  alive(): boolean;
  dispose(): Promise<void>;
}

class ModelWorker implements Isolated {
  readonly #name: string;
  readonly #child: ChildProcess;
  readonly #pending = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void }>();
  #next = 0;
  #dead = false;

  private constructor(name: string, child: ChildProcess, onProgress?: (progress: unknown) => void) {
    this.#name = name;
    this.#child = child;
    this.#hold(false);
    child.on("message", (message: WorkerReply) => {
      if ("progress" in message) return onProgress?.(message.progress);
      const call = this.#pending.get(message.id);
      if (!call) return;
      this.#settle(message.id);
      if (message.ok) call.resolve(message.value);
      else call.reject(Object.assign(new Error(message.message), { missing: message.missing }));
    });
    child.on("error", (error) => this.#die(error));
    child.on("exit", (code, signal) => this.#die(new Error(`The model process stopped (${signal ?? `exit code ${code}`})`)));
  }

  static async start(name: string, spec: WorkerSpec, packageName: string, onProgress?: (progress: unknown) => void): Promise<{ worker: ModelWorker; value: unknown }> {
    const { fork } = await importPeer<typeof import("node:child_process")>("node:child_process");
    // Kept in a variable so browser bundlers do not try to bundle a file only servers use.
    const here = import.meta.url;
    const file = here.endsWith(".ts") ? "./worker.ts" : "./worker.js";
    // "advanced" serialization sends audio as binary. Flags such as --inspect must not carry over to the child.
    const child = fork(new URL(file, here), [], { serialization: "advanced", execArgv: [], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    const worker = new ModelWorker(name, child, onProgress);
    try {
      return { worker, value: await worker.call({ op: "load", spec }) };
    } catch (cause) {
      const started = worker.alive();
      await worker.dispose();
      const message = (cause as { missing?: boolean }).missing
        ? `Install ${packageName} to run this model`
        : started
          ? `Could not load ${spec.model} on ${spec.device}: ${(cause as Error).message}`
          : "Could not start the model process. If your server code is bundled, keep voiceai-sdk external or pass worker: false";
      throw new VoiceError("unsupported", { provider: name, cause, message });
    }
  }

  call(operation: Operation): Promise<unknown> {
    if (this.#dead) return Promise.reject(new VoiceError("provider_error", { provider: this.#name, message: "The model process stopped" }));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#hold(true);
      this.#child.send({ id, ...operation } satisfies WorkerRequest, (error) => error && this.#die(error));
    });
  }

  alive(): boolean {
    return !this.#dead;
  }

  async dispose(): Promise<void> {
    this.#die(new Error("The model was unloaded"));
    this.#child.kill();
  }

  #settle(id: number): void {
    this.#pending.delete(id);
    if (!this.#pending.size) this.#hold(false);
  }

  /** An idle model must not keep the program running, but one that is working must. */
  #hold(open: boolean): void {
    const channel = this.#child.channel as { ref?(): void; unref?(): void } | null | undefined;
    if (open) {
      this.#child.ref();
      channel?.ref?.();
    } else {
      this.#child.unref();
      channel?.unref?.();
    }
  }

  #die(error: Error): void {
    if (this.#dead) return;
    this.#dead = true;
    for (const [id, call] of [...this.#pending]) {
      this.#settle(id);
      call.reject(new VoiceError("provider_error", { provider: this.#name, cause: error, message: error.message }));
    }
  }
}

type Spec = Omit<WorkerSpec, "kind" | "progress">;

/** An ONNX model with one input and one output in its own process. */
export async function isolatedOnnx(name: string, bytes: Uint8Array, providers: string[], modules?: WorkerSpec["modules"]): Promise<{ run: OnnxRun } & Isolated> {
  const { worker } = await ModelWorker.start(name, { kind: "onnx", model: name, bytes, device: providers.join(), progress: false, modules }, "onnxruntime-node");
  return {
    run: async (data, dims) => (await worker.call({ op: "onnx", data, dims })) as Float32Array,
    alive: () => worker.alive(),
    dispose: () => worker.dispose(),
  };
}

/** One call of a voice isolator in its own process. */
export async function isolatedIsolator(files: IsolatorFiles, providers: string[], modules?: WorkerSpec["modules"]): Promise<VoiceIsolatorStream & Isolated> {
  const { worker } = await ModelWorker.start("isolator", { kind: "isolator", model: "isolator", files, device: providers.join(), progress: false, modules }, "onnxruntime-node");
  return {
    process: async (pcm) => (await worker.call({ op: "isolate", pcm })) as Int16Array,
    enroll: async (sample) => void (await worker.call({ op: "enroll", sample })),
    close: () => void worker.dispose(),
    alive: () => worker.alive(),
    dispose: () => worker.dispose(),
  };
}

/** A Transformers.js speech recognition pipeline in its own process. */
export async function isolatedPipeline(name: string, spec: Spec, onProgress?: (progress: unknown) => void): Promise<AsrPipeline & Isolated> {
  const { worker } = await ModelWorker.start(name, { ...spec, kind: "asr", progress: !!onProgress }, "@huggingface/transformers", onProgress);
  const run = async (audio: Float32Array, options?: Record<string, unknown>) => (await worker.call({ op: "asr", audio, options })) as { text: string };
  return Object.assign(run, { alive: () => worker.alive(), dispose: () => worker.dispose() });
}

/** Kokoro in its own process. */
export async function isolatedKokoro(name: string, spec: Spec, onProgress?: (progress: unknown) => void): Promise<KokoroEngine & Isolated> {
  const { worker, value } = await ModelWorker.start(name, { ...spec, kind: "tts", progress: !!onProgress }, "kokoro-js", onProgress);
  return {
    voices: value as KokoroEngine["voices"],
    generate: async (text, options) => (await worker.call({ op: "tts", text, options })) as { audio: Float32Array; sampling_rate: number },
    alive: () => worker.alive(),
    dispose: () => worker.dispose(),
  };
}
