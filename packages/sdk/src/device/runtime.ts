import { VoiceError } from "../errors.ts";
import type { Provider } from "../types.ts";

export type Runtime = "browser" | "node" | "bun" | "deno" | "workerd" | "react-native" | "unknown";

export interface DeviceReport {
  runtime: Runtime;
  /** WebAssembly is available, so WASM models can run. */
  wasm: boolean;
  /** A WebGPU adapter was found, so GPU models can run. */
  webgpu: boolean;
  /** SharedArrayBuffer is usable (cross-origin isolated), which multi-threaded WASM needs. */
  threads: boolean;
  /** Approximate device memory in GB, where the browser reports it. */
  memoryGb: number | undefined;
  cores: number | undefined;
}

export function detectRuntime(): Runtime {
  const g = globalThis as Record<string, unknown> & { navigator?: { userAgent?: string; product?: string } };
  if (typeof g.Bun !== "undefined") return "bun";
  if (typeof g.Deno !== "undefined") return "deno";
  if (g.navigator?.userAgent === "Cloudflare-Workers") return "workerd";
  if (g.navigator?.product === "ReactNative") return "react-native";
  const process = g.process as { versions?: { node?: string } } | undefined;
  if (process?.versions?.node) return "node";
  if (typeof g.window !== "undefined" || typeof g.WorkerGlobalScope !== "undefined") return "browser";
  return "unknown";
}

let webgpuCheck: Promise<boolean> | undefined;

export function hasWebGpu(): Promise<boolean> {
  webgpuCheck ??= (async () => {
    const gpu = (globalThis as { navigator?: { gpu?: { requestAdapter(): Promise<unknown> } } }).navigator?.gpu;
    if (!gpu) return false;
    try {
      return !!(await gpu.requestAdapter());
    } catch {
      return false;
    }
  })();
  return webgpuCheck;
}

/** Reports what this device can run. Use it to decide placement yourself, or to show it in a UI. */
export async function probe(): Promise<DeviceReport> {
  const nav = (globalThis as { navigator?: { deviceMemory?: number; hardwareConcurrency?: number } }).navigator;
  return {
    runtime: detectRuntime(),
    wasm: typeof WebAssembly === "object" && typeof WebAssembly.instantiate === "function",
    webgpu: await hasWebGpu(),
    threads: typeof SharedArrayBuffer !== "undefined" && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated !== false,
    memoryGb: nav?.deviceMemory,
    cores: nav?.hardwareConcurrency,
  };
}

/**
 * Imports an optional peer package by name at run time. Bundlers cannot see this import, so in browser
 * builds pass a `load: () => import("package")` option instead; that also lets the bundler split it out.
 */
export async function importPeer<T>(name: string): Promise<T> {
  const specifier = name;
  return (await import(/* @vite-ignore */ /* webpackIgnore: true */ specifier)) as T;
}

/** Whether a model can run here: on a server its package must be installed, unless `load` brings it; elsewhere it needs WebAssembly. */
export function modelAvailable(server: boolean, peer: string, load?: unknown): true | string {
  if (!server) return typeof WebAssembly === "object" ? true : "WebAssembly is not available";
  if (load || typeof import.meta.resolve !== "function") return true;
  try {
    import.meta.resolve(peer);
    return true;
  } catch {
    return `install ${peer}`;
  }
}

/** Runs async work one call at a time. Model sessions are not safe to call concurrently. */
export class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();

  /** Work whose `signal` aborts while it waits in line is dropped instead of run. */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const start = () => {
      signal?.throwIfAborted();
      return task();
    };
    const next = this.#tail.then(start, start);
    this.#tail = next.catch(() => undefined);
    return next;
  }
}

/** Caches the first successful result of `load`. A failed load, or a result that is no longer `alive`, is loaded again. */
export function lazy<T>(load: () => Promise<T>, alive: (value: T) => boolean = () => true): () => Promise<T> {
  let pending: Promise<T> | undefined;
  const start = () => {
    const attempt: Promise<T> = load().catch((error) => {
      if (pending === attempt) pending = undefined;
      throw error;
    });
    return attempt;
  };
  return async () => {
    const current = (pending ??= start());
    const value = await current;
    if (alive(value)) return value;
    // Only the first caller to notice starts a new one; the rest wait for it.
    if (pending === current) pending = start();
    return (pending ??= start());
  };
}

/** A provider that runs a downloaded model. */
export type ModelProvider = Provider & {
  readonly ext: {
    /** Downloads and loads the model now instead of on the first turn. */
    preload(): Promise<void>;
  };
};

/** Where a model runs and which options apply there. Options that would have no effect are refused. */
export function modelHost(provider: string, options: { worker?: boolean; cacheDir?: string; load?: unknown }): { server: boolean; isolated: boolean } {
  const runtime = detectRuntime();
  const server = runtime === "node" || runtime === "bun" || runtime === "deno";
  const refuse = (message: string) => {
    throw new VoiceError("unsupported", { provider, message });
  };
  if (options.worker && options.load) refuse("worker: true cannot be combined with load, because a function cannot be sent to another process");
  if (options.worker && !server) refuse("The worker option only applies to Node, Bun and Deno");
  if (options.cacheDir && options.load) refuse("cacheDir cannot be combined with load. Set env.cacheDir in your load function instead");
  if (options.cacheDir && !server) refuse("cacheDir only applies to Node, Bun and Deno. Browsers keep models in Cache Storage");
  return { server, isolated: options.worker ?? (server && !options.load) };
}
