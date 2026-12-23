import { VoiceError } from "../errors.ts";
import { decodeMulaw } from "./mulaw.ts";
import { concatBytes, pcmFromBytes } from "./pcm.ts";
import { decodeWav, decodeWavSamples, isWav, parseWavHeader, type WavFormat } from "./wav.ts";

export type Encoding = "pcm16" | "mulaw" | "opus";

/** Audio the session accepts: whole files or byte streams, as raw audio or WAV. */
export type AudioInput =
  | Uint8Array
  | ArrayBuffer
  | ArrayBufferView
  | Blob
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>;

export type AudioStream = ReadableStream<Uint8Array> | AsyncIterable<Uint8Array | string>;

export interface RawFormat {
  encoding: Encoding;
  sampleRate: number;
}

export async function readAllBytes(input: AudioInput): Promise<Uint8Array> {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof Blob !== "undefined" && input instanceof Blob) return new Uint8Array(await input.arrayBuffer());
  const chunks: Uint8Array[] = [];
  for await (const chunk of iterateBytes(input as AudioStream)) chunks.push(chunk);
  return concatBytes(chunks);
}

/** Iterates a web ReadableStream or any async iterable of bytes (Node streams included). */
export async function* iterateBytes(stream: AudioStream): AsyncGenerator<Uint8Array> {
  if (typeof ReadableStream !== "undefined" && stream instanceof ReadableStream) {
    const reader = stream.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        if (value?.byteLength) yield value;
      }
    } finally {
      reader.releaseLock();
    }
  }
  for await (const chunk of stream as AsyncIterable<Uint8Array | string>) {
    if (typeof chunk === "string") {
      throw new VoiceError("invalid_audio", { message: "Audio streams must yield bytes, not strings" });
    }
    if (chunk.byteLength) yield chunk;
  }
}

/** Decodes a complete clip (WAV, or raw audio in `format`) to PCM16 mono. */
export function decodeClip(bytes: Uint8Array, format: RawFormat): { pcm: Int16Array; sampleRate: number } {
  if (isWav(bytes)) return decodeWav(bytes);
  return { pcm: decodeRaw(bytes, format.encoding), sampleRate: format.sampleRate };
}

export function decodeRaw(bytes: Uint8Array, encoding: Encoding): Int16Array {
  if (encoding === "mulaw") return decodeMulaw(bytes);
  if (encoding === "pcm16") {
    if (bytes.length % 2) throw new VoiceError("invalid_audio", { message: "PCM16 audio has an odd number of bytes" });
    return pcmFromBytes(bytes);
  }
  throw new VoiceError("unsupported", { message: `Encoding "${encoding}" cannot be decoded by the SDK yet` });
}

/**
 * Decodes a byte stream chunk by chunk. A stream that starts with a WAV header is read with that
 * header's format; anything else is raw audio in the session's format.
 */
export class StreamDecoder {
  readonly #fallback: RawFormat;
  #head: Uint8Array | undefined = new Uint8Array(0);
  #format: (WavFormat & { raw?: Encoding }) | undefined;
  #remainder = new Uint8Array(0);
  #sampleRate: number | undefined;

  constructor(fallback: RawFormat) {
    this.#fallback = fallback;
  }

  /** Sample rate of the decoded audio, known after the first chunk. */
  get sampleRate(): number | undefined {
    return this.#sampleRate;
  }

  push(chunk: Uint8Array): Int16Array {
    if (this.#head) {
      this.#head = concatBytes([this.#head, chunk]);
      if (this.#head.length < 12) return new Int16Array(0);
      if (isWav(this.#head)) {
        const header = parseWavHeader(this.#head);
        if (!header) return new Int16Array(0);
        this.#format = header;
        this.#sampleRate = header.sampleRate;
        chunk = this.#head.subarray(header.dataOffset);
      } else {
        this.#format = { formatTag: 0, channels: 1, sampleRate: this.#fallback.sampleRate, bitsPerSample: 16, raw: this.#fallback.encoding };
        this.#sampleRate = this.#fallback.sampleRate;
        chunk = this.#head;
      }
      this.#head = undefined;
    }
    const format = this.#format!;
    if (format.raw === "mulaw") return decodeMulaw(chunk);
    const frameBytes = format.raw ? 2 : (format.bitsPerSample / 8) * format.channels;
    const joined = this.#remainder.length ? concatBytes([this.#remainder, chunk]) : chunk;
    const usable = joined.length - (joined.length % frameBytes);
    this.#remainder = joined.slice(usable);
    const body = joined.subarray(0, usable);
    if (format.raw === "pcm16") return pcmFromBytes(body);
    if (format.raw) return decodeRaw(body, format.raw);
    return decodeWavSamples(body, format);
  }
}
