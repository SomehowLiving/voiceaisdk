import { concatPcm, pcmToBytes } from "../audio/pcm.ts";
import { encodeWav } from "../audio/wav.ts";
import { errorFromStatus, toVoiceError, VoiceError } from "../errors.ts";
import { pcmChunks, responseBytes } from "../provider/index.ts";
import type { ProviderContext, TranscriptEvent } from "../types.ts";
import { anySignal, AsyncQueue, within } from "../util/async.ts";
import { attachSocket, type SocketLike } from "../util/socket.ts";

/** Options every cloud provider built on `cloudClient` takes. */
export interface CloudOptions {
  /** Server-side API key. Defaults to the provider's environment variable. Never ship it to a browser. */
  apiKey?: string;
  /**
   * How long the service may go without answering, in ms, before the call fails with `timeout` and the next
   * provider in a fallback list takes over. `transcribe` gets the length of its audio on top. Default 10000.
   */
  timeoutMs?: number;
  /** For tests and custom runtimes. */
  fetch?: typeof fetch;
  /** Must accept `{ headers }` as its second argument, as the ones in Node and Bun and the `ws` package do. */
  WebSocket?: new (url: string, init: { headers: Record<string, string> }) => SocketLike;
}

/** What a streaming adapter can do with a message from its service. */
export interface StreamControl {
  /** The service accepted the session, so audio may be sent. */
  ready(): void;
  push(event: TranscriptEvent): void;
  /** The service has sent everything, or failed. */
  finish(error?: unknown): void;
  /** All audio has been sent, so the service only owes the rest of the transcript. */
  readonly ended: boolean;
  /** How much audio the service can have heard so far, in ms. */
  readonly heardMs: number;
  /** Audio was sent faster than it was spoken, so the service may still be working through it. */
  readonly behind: boolean;
  send(message: object | string): void;
}

export interface StreamDefinition<Message> {
  url: string;
  /** How much audio to put in one message. Default 100. */
  frameMs?: number;
  /** Turns audio into a message. Sends raw PCM16 by default. */
  encode?: (pcm: Int16Array) => string;
  /** Sent as soon as the connection is open, before `ready`. */
  hello?: object;
  /** Called with each piece of audio before it is sent. */
  sending?: (pcm: Int16Array, control: StreamControl) => void | Promise<void>;
  /** Called when all audio has been sent. */
  end: (control: StreamControl) => void;
  message: (message: Message, control: StreamControl) => void;
  /** The service ends by closing the connection, so a close after `end` is a normal end. */
  endsByClosing?: boolean;
  /** A cheap URL that needs the key. Asked when a connection is refused, because sockets do not say why. */
  probe?: string;
}

/** The parts that every cloud provider needs: its key, one retry, time limits, and streams that always end. */
export function cloudClient(name: string, envName: string, options: CloudOptions, auth: (key: string) => Record<string, string>) {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? 10_000;
  const stalled = (ms: number) => () => new VoiceError("timeout", { provider: name, message: `No answer within ${Math.round(ms / 100) / 10} s` });
  const apiKey = () => options.apiKey ?? readEnv(envName);

  function headers(): Record<string, string> {
    const key = apiKey();
    if (!key) throw new VoiceError("auth", { provider: name, message: `Set ${envName} or pass apiKey` });
    return auth(key);
  }

  /** Retries once when the connection drops before a response, so one bad socket does not lose a caller's turn. */
  async function request(url: string, init: RequestInit): Promise<Response> {
    const send = () => doFetch(url, { ...init, headers: { ...headers(), ...(init.headers as Record<string, string>) } });
    const response = await send().catch((error: unknown) => {
      if (init.signal?.aborted || (toVoiceError(error) as VoiceError).code !== "network") throw error;
      return send();
    });
    if (response.ok) return response;
    throw errorFromStatus(response.status, name, await response.text().catch(() => ""));
  }

  return {
    available(): true | string {
      if (!apiKey()) return `no ${envName}`;
      if (typeof navigator !== "undefined" && (navigator as { onLine?: boolean }).onLine === false) return "offline";
      return true;
    },

    unsupported(message: string): VoiceError {
      return new VoiceError("unsupported", { provider: name, message });
    },

    /** Uploads a clip as a WAV file in a form and returns the JSON answer. */
    async transcribe<T>(url: string, audio: Int16Array, ctx: ProviderContext, form: FormData, fileField = "file", extra: Record<string, string> = {}): Promise<T> {
      form.append(fileField, new Blob([encodeWav(audio, ctx.sampleRate) as BlobPart], { type: "audio/wav" }), "audio.wav");
      const stop = new AbortController();
      const answer = request(url, { method: "POST", headers: extra, body: form, signal: anySignal(ctx.signal, stop.signal) }).then(
        (response) => response.json() as Promise<T>,
      );
      // A long recording takes a while to upload, so it gets longer.
      const limit = timeoutMs + (audio.length / ctx.sampleRate) * 1000;
      return within(answer, limit, stalled(limit)).finally(() => stop.abort());
    },

    /** Posts JSON and yields the bytes of the answer while they arrive. */
    async *post(url: string, body: object, signal: AbortSignal): AsyncGenerator<Uint8Array> {
      const stop = new AbortController();
      const answer = request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: anySignal(signal, stop.signal),
      });
      try {
        const chunks = responseBytes(await within(answer, timeoutMs, stalled(timeoutMs)));
        for (;;) {
          const { done, value } = await within(chunks.next(), timeoutMs, stalled(timeoutMs));
          if (done) return;
          yield value;
        }
      } finally {
        // Closes the connection when the audio stalled or nobody wants the rest of it.
        stop.abort();
      }
    },

    /** Like `post`, for an answer that is raw PCM16. */
    speech(url: string, body: object, signal: AbortSignal): AsyncGenerator<Int16Array> {
      return pcmChunks(this.post(url, body, signal));
    },

    async json<T>(url: string, signal: AbortSignal): Promise<T> {
      return within(
        request(url, { signal }).then((response) => response.json() as Promise<T>),
        timeoutMs,
        stalled(timeoutMs),
      );
    },

    /** Streams audio over a WebSocket and yields what the service hears. */
    async *stream<Message>(audio: AsyncIterable<Int16Array>, ctx: ProviderContext, definition: StreamDefinition<Message>): AsyncGenerator<TranscriptEvent> {
      const Socket = options.WebSocket ?? (globalThis.WebSocket as unknown as CloudOptions["WebSocket"]);
      if (!Socket) throw new VoiceError("unsupported", { provider: name, message: "No WebSocket implementation in this runtime" });
      const socket = new Socket(definition.url, { headers: headers() });
      const events = new AsyncQueue<TranscriptEvent>();
      let finished = false;
      let ended = false;
      let sentMs = 0;
      let startedAt = 0;

      let begin!: () => void;
      let refuse!: (error: unknown) => void;
      const begun = new Promise<void>((resolve, reject) => {
        begin = resolve;
        refuse = reject;
      });
      const opening = within(begun, timeoutMs, stalled(timeoutMs));
      opening.catch(() => {});

      const finish = (error?: unknown) => {
        if (finished) return;
        finished = true;
        refuse(error ?? new VoiceError("network", { provider: name, message: "The stream closed before it started" }));
        events.end(error);
      };
      const write = (data: string | Uint8Array) => {
        if (!finished) socket.send(data);
      };

      // Once all the audio is sent, the service owes the rest of the transcript.
      let lastWords: ReturnType<typeof setTimeout> | undefined;
      const awaitLastWords = () => {
        clearTimeout(lastWords);
        lastWords = setTimeout(() => finish(stalled(timeoutMs)()), timeoutMs);
      };

      const control: StreamControl = {
        ready: () => begin(),
        push: (event) => events.push(event),
        finish,
        get ended() {
          return ended;
        },
        get heardMs() {
          // A recording is sent much faster than the service gets through it.
          return Math.round(Math.min(sentMs, performance.now() - startedAt));
        },
        get behind() {
          return sentMs > performance.now() - startedAt + 500;
        },
        send: (message) => write(typeof message === "string" ? message : JSON.stringify(message)),
      };

      /** Sockets cannot see why a connection was refused, so ask over HTTP whether it was the key. */
      const refused = async () => {
        const error = new VoiceError("network", { provider: name, message: "Could not open the stream" });
        if (!definition.probe || ctx.signal.aborted) return error;
        try {
          const response = await doFetch(definition.probe, { headers: headers(), signal: anySignal(ctx.signal, AbortSignal.timeout(5000)) });
          await response.body?.cancel();
          if (response.status === 401 || response.status === 403) return errorFromStatus(response.status, name, "Invalid credentials");
        } catch {
          // Unreachable too, so the network error stands.
        }
        return error;
      };

      let opened = false;
      let explaining = false;
      const lost = () => {
        if (finished) return;
        if (ctx.signal.aborted || (ended && definition.endsByClosing)) finish();
        else if (opened) finish(new VoiceError("network", { provider: name, message: "The stream closed early" }));
        else if (!explaining) {
          explaining = true;
          void refused().then(finish);
        }
      };
      socket.addEventListener?.("open", (() => {
        opened = true;
        if (definition.hello) control.send(definition.hello);
      }) as (event: never) => void);
      socket.addEventListener?.("error", lost as (event: never) => void);
      attachSocket(socket, {
        message(data) {
          if (typeof data !== "string" || finished) return;
          opened = true;
          if (lastWords) awaitLastWords();
          let message: Message;
          try {
            message = JSON.parse(data) as Message;
          } catch {
            return;
          }
          definition.message(message, control);
        },
        close: lost,
      });

      const abort = () => {
        finish();
        try {
          socket.close(1000);
        } catch {
          // Already closed.
        }
      };
      ctx.signal.addEventListener("abort", abort, { once: true });
      if (ctx.signal.aborted) abort();

      const sender = (async () => {
        await opening;
        startedAt = performance.now();
        const send = async (pcm: Int16Array) => {
          await definition.sending?.(pcm, control);
          sentMs += (pcm.length / ctx.sampleRate) * 1000;
          write(definition.encode ? definition.encode(pcm) : pcmToBytes(pcm));
        };
        const frame = Math.round((ctx.sampleRate / 1000) * (definition.frameMs ?? 100));
        let pending: Int16Array = new Int16Array(0);
        for await (const chunk of audio) {
          if (finished) return;
          pending = pending.length ? concatPcm([pending, chunk]) : chunk;
          while (pending.length >= frame) {
            await send(pending.subarray(0, frame));
            pending = pending.subarray(frame);
          }
        }
        if (finished) return;
        if (pending.length) {
          // Services refuse very short messages, so the last one is filled up with silence.
          const last = new Int16Array(frame);
          last.set(pending);
          await send(last);
        }
        ended = true;
        awaitLastWords();
        definition.end(control);
      })();
      sender.catch((error: unknown) => finish(ctx.signal.aborted ? undefined : toVoiceError(error, name)));

      try {
        for await (const event of events) yield event;
      } finally {
        clearTimeout(lastWords);
        ctx.signal.removeEventListener("abort", abort);
        abort();
      }
    },
  };
}

/**
 * The language whose voice speaks. When a call mixes English with another language, the voice of the other one
 * speaks both, so the agent stays the same person. The other way around, an English voice has a heavy accent.
 */
export function voiceLanguage(ctx: { language?: string; languages?: readonly string[] }): string {
  const language = baseLanguage(ctx.language ?? "en");
  if (language !== "en") return language;
  return ctx.languages?.map(baseLanguage).find((other) => other !== "en") ?? language;
}

/** `"hi"`, `"hi-IN"` and `"HI"` are all `"hi"`. */
export function baseLanguage(language: string): string {
  return language.toLowerCase().split(/[-_]/)[0];
}

function readEnv(name: string): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.[name] || undefined;
}
