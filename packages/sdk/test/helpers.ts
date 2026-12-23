import { createProvider } from "../src/provider/index.ts";
import type { Provider } from "../src/types.ts";

/** A sine tone loud enough for voice activity detection to treat as speech. */
export function tone(ms: number, rate = 16000, frequency = 220, amplitude = 9000): Int16Array {
  const out = new Int16Array(Math.round((ms / 1000) * rate));
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.sin((2 * Math.PI * frequency * i) / rate) * amplitude);
  return out;
}

export function silence(ms: number, rate = 16000): Int16Array {
  return new Int16Array(Math.round((ms / 1000) * rate));
}

export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `condition` holds, polling every 5 ms. */
export async function until(condition: () => boolean, timeoutMs = 3000, label = "condition"): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await tick(5);
  }
}

/** A minimal standard-shaped WebSocket for tests. */
export class FakeSocket {
  readyState = 1;
  binaryType = "blob";
  sent: (string | Uint8Array)[] = [];
  closedWith: number | undefined;
  #listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: never) => void): void {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type)!.add(listener as (event: unknown) => void);
  }

  removeEventListener(type: string, listener: (event: never) => void): void {
    this.#listeners.get(type)?.delete(listener as (event: unknown) => void);
  }

  send(data: string | ArrayBufferLike | ArrayBufferView): void {
    this.sent.push(typeof data === "string" ? data : new Uint8Array(ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data));
  }

  close(code?: number): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.closedWith = code;
    this.dispatch("close", { code });
  }

  dispatch(type: string, event: unknown = {}): void {
    for (const listener of [...(this.#listeners.get(type) ?? [])]) listener(event);
  }

  /** Simulates a message from the other end. */
  receive(data: string | Uint8Array): void {
    this.dispatch("message", { data: typeof data === "string" ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) });
  }

  json(): { [key: string]: unknown }[] {
    return this.sent.filter((m): m is string => typeof m === "string").map((m) => JSON.parse(m));
  }

  binary(): Uint8Array[] {
    return this.sent.filter((m): m is Uint8Array => m instanceof Uint8Array);
  }
}

/** A cloud-like provider whose every call fails, to exercise fallbacks. */
export function broken(name = "broken", code: "network" | "rate_limited" | "auth" = "network"): Provider {
  const fail = async () => {
    const { VoiceError } = await import("../src/errors.ts");
    throw new VoiceError(code, { provider: name });
  };
  return createProvider({
    name,
    placement: "cloud",
    capabilities: { voices: true },
    transcribe: fail,
    async *speak() {
      await fail();
    },
  });
}
