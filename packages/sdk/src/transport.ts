import { concatPcm, pcmFromBytes } from "./audio/pcm.ts";
import { AsyncQueue, abortError, now } from "./util/async.ts";

/**
 * Carries audio between a caller and a session. Positions are counted in samples at
 * `outputSampleRate`. Audio removed by `clear()` no longer counts as written.
 */
export interface Transport {
  readonly name: string;
  /** Sample rate of `input`. */
  readonly inputSampleRate: number;
  /** Sample rate `play` expects. */
  readonly outputSampleRate: number;
  /** The caller's audio as PCM16 mono. Ends when the caller disconnects. */
  readonly input: AsyncIterable<Int16Array>;
  /** Queues audio for the caller to hear. */
  play(pcm: Int16Array): void;
  /** Drops audio that is queued but not yet heard. */
  clear(): void;
  /** Samples queued so far, minus cleared ones. */
  written(): number;
  /** Samples the caller has heard so far (exact or estimated, depending on the transport). */
  played(): number;
  /** Resolves when `played()` reaches `position`, when that audio is cleared, or when the transport closes. */
  waitForPlayback(position: number, signal?: AbortSignal): Promise<void>;
  close(): void | Promise<void>;
}

/**
 * Estimates playback position for transports that only learn about playback from occasional acks
 * (Twilio marks, WebSocket clients). Between acks it assumes audio plays in real time.
 */
export class PlaybackClock {
  readonly sampleRate: number;
  #written = 0;
  #syncPosition = 0;
  #syncTime: number;
  #closed = false;
  #wakers = new Set<() => void>();

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.#syncTime = now();
  }

  written(): number {
    return this.#written;
  }

  played(): number {
    if (this.#closed) return this.#written;
    const estimate = this.#syncPosition + ((now() - this.#syncTime) / 1000) * this.sampleRate;
    return Math.min(this.#written, Math.floor(estimate));
  }

  write(samples: number): void {
    // When everything queued has already played, playback of new audio starts now.
    if (this.played() >= this.#written) {
      this.#syncPosition = this.#written;
      this.#syncTime = now();
    }
    this.#written += samples;
    this.#wake();
  }

  /** The client reports that it has played up to `position`. */
  ack(position: number): void {
    this.#syncPosition = Math.min(position, this.#written);
    this.#syncTime = now();
    this.#wake();
  }

  clear(): void {
    const position = this.played();
    this.#written = position;
    this.#syncPosition = position;
    this.#syncTime = now();
    this.#wake();
  }

  close(): void {
    this.#closed = true;
    this.#wake();
  }

  async waitFor(position: number, signal?: AbortSignal): Promise<void> {
    for (;;) {
      if (signal?.aborted) throw abortError(signal);
      if (this.#closed || this.#written < position || this.played() >= position) return;
      const remainingMs = ((position - this.played()) / this.sampleRate) * 1000;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.#wakers.delete(done);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, Math.max(5, Math.min(remainingMs + 5, 250)));
        this.#wakers.add(done);
        signal?.addEventListener("abort", done, { once: true });
      });
    }
  }

  #wake(): void {
    for (const wake of [...this.#wakers]) wake();
  }
}

export interface MemoryTransportOptions {
  /** Sample rate in both directions. Default 16000. */
  sampleRate?: number;
  outputSampleRate?: number;
  /**
   * How played audio is counted. `"instant"` (default) counts audio as heard as soon as it is queued.
   * `"realtime"` plays it at real speed. `"manual"` waits for `caller.listen()` to consume it.
   */
  playback?: "instant" | "realtime" | "manual";
}

/** The other end of a memory transport: your test, or code that feeds audio in-process. */
export interface MemoryCaller {
  /** Sends caller audio: PCM16 samples, or little-endian PCM16 bytes. */
  send(audio: Int16Array | Uint8Array): void;
  /** Sends `ms` of silence. */
  silence(ms: number): void;
  /** Ends the caller's audio, like a hang-up. */
  hangup(): void;
  /** In manual playback mode, marks up to `samples` of queued audio as heard and returns it. */
  listen(samples?: number): Int16Array;
  /** Everything the session has queued that was not cleared, in order. */
  output(): Int16Array;
  /** How many times the session cleared queued audio (once per barge-in). */
  readonly clears: number;
}

/** An in-process transport for tests and for wiring sessions together without a network. */
export function memoryTransport(options: MemoryTransportOptions = {}): { transport: Transport; caller: MemoryCaller } {
  const inputRate = options.sampleRate ?? 16000;
  const outputRate = options.outputSampleRate ?? inputRate;
  const mode = options.playback ?? "instant";
  const input = new AsyncQueue<Int16Array>();
  const clock = new PlaybackClock(outputRate);
  let queue: Int16Array[] = [];
  let kept: Int16Array[] = [];
  let written = 0;
  let played = 0;
  let clears = 0;
  let closed = false;
  const waiters = new Set<() => void>();
  const wake = () => waiters.forEach((w) => w());

  const transport: Transport = {
    name: "memory",
    inputSampleRate: inputRate,
    outputSampleRate: outputRate,
    input,
    play(pcm) {
      if (closed || !pcm.length) return;
      kept.push(pcm);
      if (mode === "realtime") return clock.write(pcm.length);
      written += pcm.length;
      if (mode === "instant") played = written;
      else queue.push(pcm);
      wake();
    },
    clear() {
      clears++;
      if (mode === "realtime") {
        const heard = clock.played();
        clock.clear();
        kept = [trim(concatPcm(kept), heard)];
        return;
      }
      queue = [];
      kept = [trim(concatPcm(kept), played)];
      written = played;
      wake();
    },
    written: () => (mode === "realtime" ? clock.written() : written),
    played: () => (mode === "realtime" ? clock.played() : played),
    async waitForPlayback(position, signal) {
      if (mode === "realtime") return clock.waitFor(position, signal);
      while (!closed && written >= position && played < position) {
        if (signal?.aborted) throw abortError(signal);
        await new Promise<void>((resolve) => {
          const done = () => {
            waiters.delete(done);
            signal?.removeEventListener("abort", done);
            resolve();
          };
          waiters.add(done);
          signal?.addEventListener("abort", done, { once: true });
        });
      }
    },
    close() {
      closed = true;
      clock.close();
      input.end();
      wake();
    },
  };

  const caller: MemoryCaller = {
    send(audio) {
      input.push(audio instanceof Int16Array ? audio : pcmFromBytes(audio));
    },
    silence(ms) {
      input.push(new Int16Array(Math.round((ms / 1000) * inputRate)));
    },
    hangup() {
      input.end();
    },
    listen(samples = Infinity) {
      const out: Int16Array[] = [];
      let budget = samples;
      while (queue.length && budget > 0) {
        const head = queue[0];
        if (head.length <= budget) {
          out.push(queue.shift()!);
          budget -= head.length;
        } else {
          out.push(head.subarray(0, budget));
          queue[0] = head.subarray(budget);
          budget = 0;
        }
      }
      const pcm = concatPcm(out);
      played += pcm.length;
      wake();
      return pcm;
    },
    output: () => concatPcm(kept),
    get clears() {
      return clears;
    },
  };

  return { transport, caller };
}

function trim(pcm: Int16Array, length: number): Int16Array {
  return pcm.length > length ? pcm.slice(0, length) : pcm;
}
