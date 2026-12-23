import { encodeMulaw } from "./audio/mulaw.ts";
import { concatBytes, concatPcm, pcmToBytes, samplesToMs } from "./audio/pcm.ts";
import { wavHeader } from "./audio/wav.ts";
import { isAbortError } from "./errors.ts";

export type SpeechFormat = "pcm16" | "wav" | "mulaw";

export interface SpeechChunk {
  /** Audio bytes in the requested format. With `wav`, the first chunk starts with a streaming WAV header. */
  data: Uint8Array;
  /** Duration of this chunk in milliseconds. */
  ms: number;
}

export interface SpeakResult {
  /** False when the speech was cancelled or interrupted before it finished. */
  ok: boolean;
  audio: Uint8Array;
  durationMs: number;
  characters: number;
  sampleRate: number;
  format: SpeechFormat;
  /** The text that was synthesized. */
  text: string;
}

/** One synthesized piece of audio and the text segment it belongs to. */
export interface SynthChunk {
  pcm: Int16Array;
  text: string;
  index: number;
}

/**
 * The result of `session.speak`. Iterate it to receive audio as it is synthesized, or await it for the
 * whole clip. Both can be used on the same Speech: iteration replays chunks that already arrived.
 */
export class Speech implements AsyncIterable<SpeechChunk>, PromiseLike<SpeakResult> {
  readonly id: string;
  readonly sampleRate: number;
  readonly format: SpeechFormat;
  readonly #controller: AbortController;
  readonly #chunks: Int16Array[] = [];
  readonly #segments: string[] = [];
  #done = false;
  #cancelled = false;
  #error: unknown;
  #wakers: (() => void)[] = [];
  readonly #result: Promise<SpeakResult>;

  constructor(
    id: string,
    source: AsyncIterable<SynthChunk>,
    options: { sampleRate: number; format: SpeechFormat; controller: AbortController },
  ) {
    this.id = id;
    this.sampleRate = options.sampleRate;
    this.format = options.format;
    this.#controller = options.controller;
    this.#result = this.#pump(source);
    // Avoid an unhandled rejection when the caller only iterates.
    this.#result.catch(() => {});
  }

  /** The text synthesized so far. */
  get text(): string {
    return this.#segments.filter(Boolean).join(" ");
  }

  /** Stops synthesis. Awaiting the Speech then resolves with `ok: false` and the audio made so far. */
  cancel(): void {
    this.#cancelled = true;
    this.#controller.abort();
  }

  then<A = SpeakResult, B = never>(
    onFulfilled?: ((value: SpeakResult) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.#result.then(onFulfilled, onRejected);
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SpeechChunk> {
    let index = 0;
    let first = true;
    for (;;) {
      while (index < this.#chunks.length) {
        const pcm = this.#chunks[index++];
        let data = this.#encode(pcm);
        if (first && this.format === "wav") data = concatBytes([wavHeader(this.sampleRate, 0xffffffff), data]);
        first = false;
        yield { data, ms: samplesToMs(pcm.length, this.sampleRate) };
      }
      if (this.#done) {
        if (this.#error !== undefined) throw this.#error;
        return;
      }
      await new Promise<void>((resolve) => this.#wakers.push(resolve));
    }
  }

  async #pump(source: AsyncIterable<SynthChunk>): Promise<SpeakResult> {
    try {
      for await (const chunk of source) {
        this.#segments[chunk.index] = chunk.text;
        if (chunk.pcm.length) {
          this.#chunks.push(chunk.pcm);
          this.#wake();
        }
      }
    } catch (error) {
      if (!(this.#cancelled && isAbortError(error))) this.#error = error;
    } finally {
      this.#done = true;
      this.#wake();
    }
    if (this.#error !== undefined) throw this.#error;
    const pcm = concatPcm(this.#chunks);
    let audio = this.#encode(pcm);
    if (this.format === "wav") audio = concatBytes([wavHeader(this.sampleRate, audio.length), audio]);
    const text = this.text;
    return {
      ok: !this.#cancelled && !this.#controller.signal.aborted,
      audio,
      durationMs: samplesToMs(pcm.length, this.sampleRate),
      characters: text.length,
      sampleRate: this.sampleRate,
      format: this.format,
      text,
    };
  }

  #encode(pcm: Int16Array): Uint8Array {
    return this.format === "mulaw" ? encodeMulaw(pcm) : pcmToBytes(pcm);
  }

  #wake(): void {
    const wakers = this.#wakers;
    this.#wakers = [];
    for (const wake of wakers) wake();
  }
}
