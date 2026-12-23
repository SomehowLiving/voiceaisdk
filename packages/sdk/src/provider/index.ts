import { pcmFromBytes } from "../audio/pcm.ts";
import { VoiceError } from "../errors.ts";
import type { Capabilities, Placement, Provider } from "../types.ts";

export { VoiceError, errorFromStatus, toVoiceError, type VoiceErrorCode } from "../errors.ts";
export type {
  Capabilities,
  Placement,
  Provider,
  ProviderContext,
  ProviderTranscript,
  SpeakContext,
  TranscriptEvent,
  VadModel,
  Voice,
  Word,
} from "../types.ts";

export type ProviderDefinition = Omit<Provider, "capabilities" | "placement"> & {
  capabilities?: Partial<Capabilities>;
  /** Where the provider runs. Defaults to `"cloud"`. */
  placement?: Placement;
};

export const NO_CAPABILITIES: Capabilities = Object.freeze({
  streamingStt: false,
  streamingTts: false,
  speechToSpeech: false,
  wordTimings: false,
  diarization: false,
  interruptions: false,
  voices: false,
});

/** Fills in defaults and checks a provider object. */
export function createProvider<Ext extends Record<string, unknown>>(definition: ProviderDefinition & { ext: Ext }): Provider & { readonly ext: Ext };
export function createProvider(definition: ProviderDefinition): Provider;
export function createProvider(definition: ProviderDefinition): Provider {
  if (!definition.name || typeof definition.name !== "string") {
    throw new VoiceError("unsupported", { message: "A provider needs a name" });
  }
  if (!definition.transcribe && !definition.listen && !definition.speak && !definition.vad) {
    throw new VoiceError("unsupported", {
      provider: definition.name,
      message: "A provider must implement at least one of transcribe, listen, speak or vad",
    });
  }
  return {
    ...definition,
    placement: definition.placement ?? "cloud",
    capabilities: { ...NO_CAPABILITIES, ...definition.capabilities },
  };
}

/**
 * Builds a provider factory from a function of your options.
 *
 * ```ts
 * export const myEngine = defineProvider((options: { apiKey?: string } = {}) => ({
 *   name: "my-engine",
 *   capabilities: { voices: true },
 *   async transcribe(audio, ctx) { ... },
 * }));
 * ```
 */
export function defineProvider<Options = void>(
  build: (options: Options) => ProviderDefinition,
): (...args: Options extends void ? [] | [Options] : [] | [Options]) => Provider {
  return ((options?: Options) => createProvider(build(options as Options))) as never;
}

/** Turns a stream of little-endian PCM16 bytes into aligned sample chunks. */
export async function* pcmChunks(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<Int16Array> {
  let carry: number | undefined;
  for await (const chunk of bytes) {
    if (!chunk.byteLength) continue;
    let data = chunk;
    if (carry !== undefined) {
      data = new Uint8Array(chunk.byteLength + 1);
      data[0] = carry;
      data.set(chunk, 1);
      carry = undefined;
    }
    if (data.byteLength % 2) {
      carry = data[data.byteLength - 1];
      data = data.subarray(0, data.byteLength - 1);
    }
    if (data.byteLength) yield pcmFromBytes(data);
  }
}

/** Iterates the body of a fetch Response. */
export async function* responseBytes(response: Response): AsyncGenerator<Uint8Array> {
  if (!response.body) return;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    reader.releaseLock();
  }
}
