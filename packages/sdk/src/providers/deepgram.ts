import { pcmToBytes } from "../audio/pcm.ts";
import { encodeWav } from "../audio/wav.ts";
import { errorFromStatus, toVoiceError, VoiceError } from "../errors.ts";
import { createProvider, pcmChunks, responseBytes } from "../provider/index.ts";
import type { Provider, ProviderContext, TranscriptEvent, Voice, Word } from "../types.ts";
import { anySignal, AsyncQueue, within } from "../util/async.ts";
import { languageCode } from "../util/languages.ts";
import { attachSocket, type SocketLike } from "../util/socket.ts";

export interface DeepgramOptions {
  /** Server-side API key. Defaults to `DEEPGRAM_API_KEY`. Never ship it to a browser. */
  apiKey?: string;
  /**
   * Returns a short-lived token instead of using an API key, for code that runs in a browser.
   * Mint tokens on your server with `deepgramToken()`.
   */
  accessToken?: () => string | Promise<string>;
  /** Speech-to-text model. Default `"nova-3"`. */
  model?: string;
  /** Text-to-speech voice model for every language. By default the session's `language` picks one. */
  voice?: string;
  /** Silence in ms after which Deepgram ends an utterance in `listen`. Default 300. */
  endpointingMs?: number;
  /** Label speakers in transcripts. Default false. */
  diarize?: boolean;
  /**
   * How long Deepgram may go without answering, in ms, before the call fails with `timeout` and the next
   * provider in a fallback list takes over. `transcribe` gets the length of its audio on top. Default 10000.
   */
  timeoutMs?: number;
  /** Default `https://api.deepgram.com`. */
  baseUrl?: string;
  /** For tests and custom runtimes. */
  fetch?: typeof fetch;
  WebSocket?: new (url: string, protocols?: string | string[]) => SocketLike;
}

const NAME = "deepgram";
const TTS_RATES = [16000, 24000, 8000, 48000, 32000];
/** The languages Deepgram speaks, each with a voice made for it. */
const VOICES: Record<string, string> = {
  en: "aura-2-thalia-en",
  es: "aura-2-celeste-es",
  de: "aura-2-viktoria-de",
  fr: "aura-2-agathe-fr",
  it: "aura-2-livia-it",
  ja: "aura-2-izanami-ja",
  nl: "aura-2-rhea-nl",
};

/** What Nova-3 can tell apart by itself. It refuses hints for other languages. */
const MULTI = new Set(
  "af ar be bn bs bg ca zh hr cs da nl en et fi fr gl de el gu he hi hu id it ja kn ko lv lt mk ms mr no fa pl pt ro ru sr sk sl es sv tl ta te th tr uk vi xh zu".split(" "),
);

/** Deepgram speech-to-text (REST and streaming) and Aura text-to-speech, over Deepgram's own HTTP and WebSocket APIs. */
export function deepgram(options: DeepgramOptions = {}): Provider {
  const base = (options.baseUrl ?? "https://api.deepgram.com").replace(/\/$/, "");
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? 10_000;
  const stalled = (ms: number) => () => new VoiceError("timeout", { provider: NAME, message: `No answer within ${Math.round(ms / 100) / 10} s` });
  const apiKey = () => options.apiKey ?? readEnv("DEEPGRAM_API_KEY");

  /** Retries once when the connection drops before a response, so one bad socket does not lose a caller's turn. */
  async function request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, init);
    } catch (error) {
      if (init.signal?.aborted || (toVoiceError(error) as VoiceError).code !== "network") throw error;
      return doFetch(url, init);
    }
  }

  /** WebSocket clients cannot see why a connection was refused, so ask over HTTP whether it was the key. */
  async function explainRefusal(error: unknown, header: string, signal: AbortSignal): Promise<unknown> {
    if (signal.aborted) return error;
    try {
      const response = await doFetch(`${base}/v1/auth/token`, { headers: { Authorization: header }, signal: anySignal(signal, AbortSignal.timeout(5000)) });
      await response.body?.cancel();
      if (response.status === 401) return errorFromStatus(401, NAME, "Invalid credentials");
    } catch {
      // Unreachable too, so the original network error stands.
    }
    return error;
  }

  async function credentials(): Promise<{ header: string; protocols: string[] }> {
    if (options.accessToken) {
      const token = await options.accessToken();
      return { header: `Bearer ${token}`, protocols: ["bearer", token] };
    }
    const key = apiKey();
    if (!key) throw new VoiceError("auth", { provider: NAME, message: "Set DEEPGRAM_API_KEY or pass apiKey or accessToken" });
    return { header: `Token ${key}`, protocols: ["token", key] };
  }

  function sttQuery(ctx: ProviderContext, extra: Record<string, string>): string {
    const params = new URLSearchParams({
      model: options.model ?? "nova-3",
      smart_format: "true",
      punctuate: "true",
      ...extra,
    });
    const model = options.model ?? "nova-3";
    if (ctx.languages && (!model.startsWith("nova-3") || ctx.languages.every((language) => MULTI.has(languageCode(language))))) {
      params.set("language", "multi");
      if (model.startsWith("nova-3")) for (const language of ctx.languages) params.append("language_hint", languageCode(language));
    } else if (ctx.language) params.set("language", ctx.language);
    if (options.diarize) params.set("diarize", "true");
    return params.toString();
  }

  async function check(response: Response): Promise<Response> {
    if (response.ok) return response;
    const body = await response.text().catch(() => "");
    throw errorFromStatus(response.status, NAME, body);
  }

  return createProvider({
    name: NAME,
    placement: "cloud",
    capabilities: {
      streamingStt: true,
      streamingTts: true,
      wordTimings: true,
      diarization: !!options.diarize,
      voices: true,
    },
    sampleRates: { output: TTS_RATES },
    speaks: Object.keys(VOICES),
    available() {
      if (!options.accessToken && !apiKey()) return "no DEEPGRAM_API_KEY";
      if (typeof navigator !== "undefined" && (navigator as { onLine?: boolean }).onLine === false) return "offline";
      return true;
    },

    async transcribe(audio, ctx) {
      const { header } = await credentials();
      const stop = new AbortController();
      const answer = request(`${base}/v1/listen?${sttQuery(ctx, {})}`, {
        method: "POST",
        headers: { Authorization: header, "Content-Type": "audio/wav" },
        body: encodeWav(audio, ctx.sampleRate) as BodyInit,
        signal: anySignal(ctx.signal, stop.signal),
      })
        .then(check)
        .then((response) => response.json() as Promise<DeepgramPrerecorded>);
      // A long recording takes a while to upload, so it gets longer.
      const limit = timeoutMs + (audio.length / ctx.sampleRate) * 1000;
      const json = await within(answer, limit, stalled(limit)).finally(() => stop.abort());
      const channel = json.results?.channels?.[0];
      const alternative = channel?.alternatives?.[0];
      return {
        text: alternative?.transcript ?? "",
        words: toWords(alternative?.words, 0),
        language: channel?.detected_language ?? alternative?.languages?.[0],
      };
    },

    async *listen(audio, ctx): AsyncGenerator<TranscriptEvent> {
      const { header, protocols } = await credentials();
      const query = sttQuery(ctx, {
        encoding: "linear16",
        sample_rate: String(ctx.sampleRate),
        channels: "1",
        interim_results: "true",
        endpointing: String(options.endpointingMs ?? 300),
        utterance_end_ms: "1000",
      });
      const url = `${base.replace(/^http/, "ws")}/v1/listen?${query}`;
      const Socket = options.WebSocket ?? (globalThis.WebSocket as unknown as new (u: string, p?: string[]) => SocketLike);
      if (!Socket) throw new VoiceError("unsupported", { provider: NAME, message: "No WebSocket implementation in this runtime" });
      const socket = new Socket(url, protocols);
      const events = new AsyncQueue<TranscriptEvent>();
      let opened = false;
      let finished = false;
      let pieces: { text: string; startMs: number; endMs: number; words: Word[]; language?: string }[] = [];

      const flush = () => {
        const text = pieces.map((p) => p.text).join(" ").trim();
        if (text) {
          events.push({
            type: "final",
            text,
            startMs: pieces[0].startMs,
            endMs: pieces[pieces.length - 1].endMs,
            words: pieces.flatMap((p) => p.words),
            ...speakerOf(pieces.flatMap((p) => p.words)),
            ...languageOfMost(pieces),
          });
        }
        pieces = [];
      };

      const connected = new Promise<void>((resolve, reject) => {
        socket.addEventListener?.("open", (() => {
          opened = true;
          resolve();
        }) as (event: never) => void);
        socket.addEventListener?.("error", (() => {
          if (!opened) reject(new VoiceError("network", { provider: NAME, message: "Could not open the Deepgram stream" }));
        }) as (event: never) => void);
        socket.addEventListener?.("close", ((event: { code?: number; reason?: string }) => {
          if (!opened) {
            const code = event?.code === 1008 || event?.code === 4001 ? "auth" : "network";
            reject(new VoiceError(code, { provider: NAME, message: `Stream closed before opening (${event?.code ?? "?"})` }));
          }
        }) as (event: never) => void);
      });
      const opening = within(connected, timeoutMs, stalled(timeoutMs)).catch(async (error: unknown) => {
        throw VoiceError.is(error, "timeout") ? error : await explainRefusal(error, header, ctx.signal);
      });

      // Once all the audio is sent, Deepgram owes the rest of the transcript.
      let lastWords: ReturnType<typeof setTimeout> | undefined;
      const awaitLastWords = () => {
        clearTimeout(lastWords);
        lastWords = setTimeout(() => events.end(stalled(timeoutMs)()), timeoutMs);
      };

      attachSocket(socket, {
        message(data) {
          if (typeof data !== "string") return;
          if (lastWords) awaitLastWords();
          let message: DeepgramStreamMessage;
          try {
            message = JSON.parse(data);
          } catch {
            return;
          }
          if (message.type === "Results") {
            const alternative = message.channel?.alternatives?.[0];
            const text = alternative?.transcript?.trim() ?? "";
            const startMs = Math.round((message.start ?? 0) * 1000);
            const endMs = Math.round(((message.start ?? 0) + (message.duration ?? 0)) * 1000);
            if (message.is_final) {
              if (text) pieces.push({ text, startMs, endMs, words: toWords(alternative?.words, 0), language: alternative?.languages?.[0] });
              if (message.speech_final) flush();
              else if (text) events.push({ type: "partial", text: pieces.map((p) => p.text).join(" "), startMs: pieces[0].startMs, endMs });
            } else if (text) {
              const sofar = [...pieces.map((p) => p.text), text].join(" ");
              events.push({ type: "partial", text: sofar, startMs: pieces[0]?.startMs ?? startMs, endMs });
            }
          } else if (message.type === "UtteranceEnd") {
            flush();
          } else if (message.type === "Error" || message.err_code) {
            events.end(new VoiceError("provider_error", { provider: NAME, message: message.description ?? message.err_msg ?? "Stream error" }));
          }
        },
        close() {
          flush();
          finished = true;
          events.end();
        },
      });

      const abort = () => {
        try {
          socket.close(1000);
        } catch {
          // Already closed.
        }
      };
      ctx.signal.addEventListener("abort", abort, { once: true });

      let keepAlive: ReturnType<typeof setInterval> | undefined;
      const sender = (async () => {
        await opening;
        if (finished) return;
        let lastSend = Date.now();
        keepAlive = setInterval(() => {
          if (Date.now() - lastSend > 4000 && !finished) socket.send(JSON.stringify({ type: "KeepAlive" }));
        }, 2000);
        for await (const chunk of audio) {
          if (finished || ctx.signal.aborted) break;
          socket.send(pcmToBytes(chunk));
          lastSend = Date.now();
        }
        if (!finished) {
          socket.send(JSON.stringify({ type: "CloseStream" }));
          awaitLastWords();
        }
      })();
      sender.catch((error) => events.end(error));

      try {
        await opening;
        yield* events;
      } finally {
        clearTimeout(lastWords);
        // Here and not in the sender, which may still be waiting for a microphone that stays open.
        clearInterval(keepAlive);
        ctx.signal.removeEventListener("abort", abort);
        if (!finished) abort();
      }
    },

    async *speak(text, ctx) {
      if (ctx.speed !== undefined && ctx.speed !== 1) {
        throw new VoiceError("unsupported", { provider: NAME, message: "The speed option is not supported by this adapter" });
      }
      // `multi` transcribes a mix of languages, so it says nothing about the reply.
      const language = !ctx.language || ctx.language === "multi" ? "en" : ctx.language.toLowerCase().split("-")[0];
      const model = ctx.voice ?? options.voice ?? VOICES[language];
      if (!model) throw new VoiceError("unsupported", { provider: NAME, message: `Deepgram has no voice for "${ctx.language}"` });
      const { header } = await credentials();
      const params = new URLSearchParams({
        model,
        encoding: "linear16",
        sample_rate: String(ctx.sampleRate),
        container: "none",
      });
      const stop = new AbortController();
      const answer = request(`${base}/v1/speak?${params}`, {
        method: "POST",
        headers: { Authorization: header, "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: anySignal(ctx.signal, stop.signal),
      }).then(check);
      try {
        const chunks = pcmChunks(responseBytes(await within(answer, timeoutMs, stalled(timeoutMs))));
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

    async listVoices({ signal }): Promise<Voice[]> {
      const { header } = await credentials();
      const response = await doFetch(`${base}/v1/models`, { headers: { Authorization: header }, signal }).then(check);
      const json = (await response.json()) as { tts?: DeepgramModel[] };
      return (json.tts ?? []).map((model) => {
        const tags = model.metadata?.tags ?? [];
        const gender = tags.includes("feminine") ? "female" : tags.includes("masculine") ? "male" : undefined;
        return {
          id: model.canonical_name ?? model.name,
          name: model.name,
          language: model.languages?.[0] ?? "en",
          ...(gender ? { gender } : {}),
        };
      });
    },
  });
}

/**
 * Mints a short-lived Deepgram token on your server, for browsers that use `deepgram({ accessToken })`.
 * Tokens last 30 seconds by default, which only needs to cover opening a request or stream.
 */
export async function deepgramToken(
  options: { apiKey?: string; ttlSeconds?: number; baseUrl?: string; fetch?: typeof fetch } = {},
): Promise<{ accessToken: string; expiresIn: number | undefined }> {
  const key = options.apiKey ?? readEnv("DEEPGRAM_API_KEY");
  if (!key) throw new VoiceError("auth", { provider: NAME, message: "Set DEEPGRAM_API_KEY or pass apiKey" });
  const doFetch = options.fetch ?? fetch;
  const response = await doFetch(`${(options.baseUrl ?? "https://api.deepgram.com").replace(/\/$/, "")}/v1/auth/grant`, {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(options.ttlSeconds ? { ttl_seconds: options.ttlSeconds } : {}),
  });
  if (!response.ok) throw errorFromStatus(response.status, NAME, await response.text().catch(() => ""));
  const json = (await response.json()) as { access_token: string; expires_in?: number };
  return { accessToken: json.access_token, expiresIn: json.expires_in };
}

function readEnv(name: string): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.[name] || undefined;
}

function toWords(words: DeepgramWord[] | undefined, offsetMs: number): Word[] {
  return (words ?? []).map((w) => ({
    text: w.punctuated_word ?? w.word,
    startMs: Math.round(w.start * 1000) + offsetMs,
    endMs: Math.round(w.end * 1000) + offsetMs,
    confidence: w.confidence,
    ...(w.speaker !== undefined ? { speaker: w.speaker } : {}),
  }));
}

function languageOfMost(pieces: { language?: string; words: Word[] }[]): { language?: string } {
  const [most] = pieces.filter((p) => p.language).sort((a, b) => b.words.length - a.words.length);
  return most ? { language: most.language } : {};
}

function speakerOf(words: Word[]): { speaker?: number } {
  const counts = new Map<number, number>();
  for (const w of words) if (w.speaker !== undefined) counts.set(w.speaker, (counts.get(w.speaker) ?? 0) + 1);
  if (!counts.size) return {};
  return { speaker: [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0] };
}

interface DeepgramWord {
  word: string;
  punctuated_word?: string;
  start: number;
  end: number;
  confidence: number;
  speaker?: number;
}

interface DeepgramPrerecorded {
  results?: {
    channels?: { detected_language?: string; alternatives?: { transcript?: string; languages?: string[]; words?: DeepgramWord[] }[] }[];
  };
}

interface DeepgramStreamMessage {
  type?: string;
  start?: number;
  duration?: number;
  is_final?: boolean;
  speech_final?: boolean;
  channel?: { alternatives?: { transcript?: string; languages?: string[]; words?: DeepgramWord[] }[] };
  description?: string;
  err_code?: string;
  err_msg?: string;
}

interface DeepgramModel {
  name: string;
  canonical_name?: string;
  languages?: string[];
  metadata?: { tags?: string[] };
}
