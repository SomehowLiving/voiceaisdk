import { floatToPcm, pcmToBytes, pcmToFloat } from "../audio/pcm.ts";
import { splitAtPauses } from "../audio/split.ts";
import { encodeWav } from "../audio/wav.ts";
import { errorFromStatus, toVoiceError, VoiceError } from "../errors.ts";
import { createProvider, pcmChunks, responseBytes } from "../provider/index.ts";
import type { Provider, ProviderContext, ProviderTranscript, TranscriptEvent, Word } from "../types.ts";
import { anySignal, AsyncQueue, within } from "../util/async.ts";
import { pickLanguage } from "../util/languages.ts";
import { attachSocket, type SocketLike } from "../util/socket.ts";
import { voiceLanguage } from "./cloud.ts";

export interface SarvamOptions {
  /** Server-side API key. Defaults to `SARVAM_API_KEY`. Sarvam has no short-lived tokens, so never use it in a browser. */
  apiKey?: string;
  /** Speech-to-text model. Default `"saaras:v4"`. */
  model?: string;
  /** Text-to-speech model. Default `"bulbul:v4-flash"`. */
  voiceModel?: string;
  /** Voice for every language, such as `"roopa_hi_companion"`. By default each language gets a voice made for it. */
  voice?: string;
  /** Up to 50 names or terms to listen for. */
  keyterms?: string[];
  /** Silence in ms after which Sarvam ends an utterance in `listen`. Default 300. */
  endpointingMs?: number;
  /**
   * How long Sarvam may go without answering, in ms, before the call fails with `timeout` and the next
   * provider in a fallback list takes over. `transcribe` gets the length of its audio on top. Default 10000.
   */
  timeoutMs?: number;
  /** Default `https://api.sarvam.ai`. */
  baseUrl?: string;
  /** For tests and custom runtimes. */
  fetch?: typeof fetch;
  WebSocket?: new (url: string, protocols?: string | string[]) => SocketLike;
}

const NAME = "sarvam";
const VOICE_MODEL = "bulbul:v4-flash";
/** The languages Sarvam speaks, each with a voice made for it. */
const VOICES: Record<string, string> = {
  // Made for mixed Hindi and English, and steadier from sentence to sentence than `aparna_hi_customer`.
  hi: "ishita_enhi_companion",
  en: "aparna_en_companion",
  bn: "roopa_bn_conversational",
  gu: "pooja_gu_conversational",
  kn: "spoorthi_kn_customer",
  ml: "nimisha_ml_companion",
  mr: "ishita_mr_conversational",
  od: "ipsita_or_customer",
  pa: "anand_pa_conversation",
  ta: "nila_ta_customer",
  te: "kavitha_te_conversation",
};
/** It also understands these, but has no voice for them. */
const LISTEN_ONLY = ["as", "ur", "ne", "kok", "ks", "sd", "sa", "sat", "mni", "brx", "mai", "doi"];
/** First letter of each script's Unicode block. Devanagari is also used for Marathi, which only `language` can tell apart. */
const SCRIPTS: [RegExp, string][] = [
  [/[\u0900-\u097f]/, "hi"],
  [/[\u0980-\u09ff]/, "bn"],
  [/[\u0a00-\u0a7f]/, "pa"],
  [/[\u0a80-\u0aff]/, "gu"],
  [/[\u0b00-\u0b7f]/, "od"],
  [/[\u0b80-\u0bff]/, "ta"],
  [/[\u0c00-\u0c7f]/, "te"],
  [/[\u0c80-\u0cff]/, "kn"],
  [/[\u0d00-\u0d7f]/, "ml"],
];
/** `transcribe` takes at most 30 s of audio per request. */
const MAX_CLIP_MS = 28_000;
/** One streamed frame may hold at most 500 ms of audio. */
const FRAME_MS = 200;
/** Sarvam closes a stream after 60 s without audio. */
const PING_MS = 20_000;

/** Sarvam speech-to-text (REST and streaming) and text-to-speech for Hindi, nine more Indian languages and English. */
export function sarvam(options: SarvamOptions = {}): Provider {
  const base = (options.baseUrl ?? "https://api.sarvam.ai").replace(/\/$/, "");
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? 10_000;
  const stalled = (ms: number) => () => new VoiceError("timeout", { provider: NAME, message: `No answer within ${Math.round(ms / 100) / 10} s` });
  const apiKey = () => options.apiKey ?? readEnv("SARVAM_API_KEY");

  function credentials(): string {
    const key = apiKey();
    if (!key) throw new VoiceError("auth", { provider: NAME, message: "Set SARVAM_API_KEY or pass apiKey" });
    return key;
  }

  /** Retries once when the connection drops before a response, so one bad socket does not lose a caller's turn. */
  async function request(path: string, init: RequestInit): Promise<Response> {
    const send = () => doFetch(`${base}${path}`, init);
    const response = await send().catch((error: unknown) => {
      if (init.signal?.aborted || (toVoiceError(error) as VoiceError).code !== "network") throw error;
      return send();
    });
    if (response.ok) return response;
    throw errorFromStatus(response.status, NAME, await response.text().catch(() => ""));
  }

  /** Detects the language of the clip when it can be one of several. */
  async function transcribeClip(audio: Int16Array, ctx: ProviderContext): Promise<SarvamTranscript> {
    if (!ctx.languages) return hearClip(audio, ctx, ctx.language);
    const heard = await hearClip(audio, ctx, undefined);
    if (!heard.transcript?.trim() || !heard.language_code || pickLanguage(ctx.languages, heard.language_code)) return heard;
    // It took the clip for a language that nobody speaks here, such as Marathi instead of Hindi.
    return hearClip(audio, ctx, ctx.language);
  }

  async function hearClip(audio: Int16Array, ctx: ProviderContext, language: string | undefined): Promise<SarvamTranscript> {
    const form = new FormData();
    form.set("file", new Blob([encodeWav(audio, ctx.sampleRate) as BlobPart], { type: "audio/wav" }), "audio.wav");
    form.set("model", options.model ?? "saaras:v4");
    form.set("timestamp_granularity", "word");
    form.set("language_code", language ? codeFor(language) : "unknown");
    if (options.keyterms?.length) form.set("keyterms", JSON.stringify(options.keyterms));
    const stop = new AbortController();
    const answer = request("/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": credentials() },
      body: form,
      signal: anySignal(ctx.signal, stop.signal),
    }).then((response) => response.json() as Promise<SarvamTranscript>);
    // A long recording takes a while to upload, so it gets longer.
    const limit = timeoutMs + (audio.length / ctx.sampleRate) * 1000;
    return within(answer, limit, stalled(limit)).finally(() => stop.abort());
  }

  return createProvider({
    name: NAME,
    placement: "cloud",
    capabilities: { streamingStt: true, streamingTts: true, wordTimings: true, voices: true },
    sampleRates: { input: [16000, 8000], output: [24000, 16000, 8000, 22050] },
    languages: [...Object.keys(VOICES), "or", ...LISTEN_ONLY],
    speaks: [...Object.keys(VOICES), "or"],
    // Told one language, a live stream writes everything in its script: English becomes "व्हाट इज़ द वेदर". Its own
    // detection starts out with English for every turn. For whole clips it works.
    turnMode: ({ languages }) => (languages ? "batch" : "stream"),
    available() {
      if (!apiKey()) return "no SARVAM_API_KEY";
      if (typeof navigator !== "undefined" && (navigator as { onLine?: boolean }).onLine === false) return "offline";
      return true;
    },

    async transcribe(audio, ctx): Promise<ProviderTranscript> {
      const texts: string[] = [];
      const words: Word[] = [];
      let language: string | undefined;
      let offsetMs = 0;
      const clips = audio.length > (MAX_CLIP_MS / 1000) * ctx.sampleRate ? splitAtPauses(pcmToFloat(audio), ctx.sampleRate, MAX_CLIP_MS).map(floatToPcm) : [audio];
      for (const clip of clips) {
        const json = await transcribeClip(clip, ctx);
        if (json.transcript?.trim()) texts.push(json.transcript.trim());
        words.push(...toWords(json.words, offsetMs));
        language ??= json.language_code ?? undefined;
        offsetMs += (clip.length / ctx.sampleRate) * 1000;
      }
      return { text: texts.join(" "), words, language };
    },

    async *listen(audio, ctx): AsyncGenerator<TranscriptEvent> {
      const key = credentials();
      const params = new URLSearchParams({
        language_code: ctx.language && !ctx.languages ? codeFor(ctx.language).replace("od-IN", "or-IN") : "auto",
        model: options.model ?? "saaras:v4",
        stream_type: "fast",
        encoding: "linear16",
        sample_rate: String(ctx.sampleRate),
        silence_duration_ms: String(options.endpointingMs ?? 300),
        timestamp_granularity: "word",
      });
      if (options.keyterms?.length) params.set("keyterms", JSON.stringify(options.keyterms));
      const Socket = options.WebSocket ?? (globalThis.WebSocket as unknown as new (u: string, p?: string[]) => SocketLike);
      if (!Socket) throw new VoiceError("unsupported", { provider: NAME, message: "No WebSocket implementation in this runtime" });
      const socket = new Socket(`${base.replace(/^http/, "ws")}/speech-to-text-realtime/ws?${params}`, [`api-subscription-key.${key}`]);
      const events = new AsyncQueue<TranscriptEvent>();
      let finished = false;

      // Sarvam accepts the connection before it checks the key, so only `session.begin` means that it is ready.
      let begin!: () => void;
      let refuse!: (error: unknown) => void;
      const begun = new Promise<void>((resolve, reject) => {
        begin = resolve;
        refuse = reject;
      });
      const opening = within(begun, timeoutMs, stalled(timeoutMs));
      opening.catch(() => {});
      const finish = (error?: unknown) => {
        finished = true;
        refuse(error ?? new VoiceError("network", { provider: NAME, message: "The stream closed before it started" }));
        events.end(error);
      };

      // Once all the audio is sent, Sarvam owes the rest of the transcript.
      let lastWords: ReturnType<typeof setTimeout> | undefined;
      const awaitLastWords = () => {
        clearTimeout(lastWords);
        lastWords = setTimeout(() => finish(stalled(timeoutMs)()), timeoutMs);
      };

      let ended = false;
      socket.addEventListener?.("error", (() => {
        refuse(new VoiceError("network", { provider: NAME, message: "Could not open the Sarvam stream" }));
      }) as (event: never) => void);
      attachSocket(socket, {
        message(data) {
          if (typeof data !== "string") return;
          if (lastWords) awaitLastWords();
          let message: SarvamStreamMessage;
          try {
            message = JSON.parse(data);
          } catch {
            return;
          }
          const text = message.text?.trim() ?? "";
          if (message.event === "session.begin") begin();
          else if (message.event === "transcript.partial" || message.event === "transcript.final") {
            if (!text) return;
            const words = toWords(message.words, 0);
            const startMs = words[0]?.startMs ?? Math.round((message.speech_start_s ?? 0) * 1000);
            events.push({
              type: message.event === "transcript.final" ? "final" : "partial",
              text,
              startMs,
              endMs: Math.max(startMs, words.at(-1)?.endMs ?? Math.round((message.speech_end_s ?? 0) * 1000)),
              ...(words.length ? { words } : {}),
              ...(message.language ? { language: message.language } : {}),
            });
          } else if (message.event === "session.end") finish();
          else if (message.event === "error" && message.is_fatal) finish(streamError(message));
        },
        close() {
          // Sarvam says when it is done, so a close before that lost part of the transcript.
          finish(ended || ctx.signal.aborted ? undefined : new VoiceError("network", { provider: NAME, message: "The stream closed early" }));
        },
      });

      const close = () => {
        try {
          socket.close(1000);
        } catch {
          // Already closed.
        }
      };
      const abort = () => {
        finish();
        close();
      };
      ctx.signal.addEventListener("abort", abort, { once: true });
      if (ctx.signal.aborted) abort();

      let keepAlive: ReturnType<typeof setInterval> | undefined;
      const sender = (async () => {
        await opening;
        if (finished) return;
        keepAlive = setInterval(() => {
          if (!finished) socket.send(JSON.stringify({ event: "ping" }));
        }, PING_MS);
        const frame = (ctx.sampleRate / 1000) * FRAME_MS;
        for await (const chunk of audio) {
          for (let at = 0; at < chunk.length && !finished; at += frame) socket.send(pcmToBytes(chunk.subarray(at, at + frame)));
          if (finished) return;
        }
        if (finished) return;
        ended = true;
        socket.send(JSON.stringify({ event: "end" }));
        awaitLastWords();
      })();
      sender.catch((error: unknown) => finish(ctx.signal.aborted ? undefined : toVoiceError(error, NAME)));

      try {
        for await (const event of events) yield event;
      } finally {
        clearTimeout(lastWords);
        // Here and not in the sender, which may still be waiting for a microphone that stays open.
        clearInterval(keepAlive);
        ctx.signal.removeEventListener("abort", abort);
        // Sarvam leaves the closing to us, also after `session.end`.
        abort();
      }
    },

    async *speak(text, ctx) {
      const language = ctx.language ? baseLanguage(ctx.language) : (SCRIPTS.find(([script]) => script.test(text))?.[1] ?? "en");
      if (!VOICES[language]) throw new VoiceError("unsupported", { provider: NAME, message: `Sarvam understands "${ctx.language}" but cannot speak it` });
      const pace = ctx.speed ?? 1;
      if (pace < 0.5 || pace > 2) throw new VoiceError("unsupported", { provider: NAME, message: "speed must be between 0.5 and 2" });
      const model = options.voiceModel ?? VOICE_MODEL;
      // The built-in voices belong to the default model; others pick their own.
      const speaker = ctx.voice ?? options.voice ?? (model === VOICE_MODEL ? VOICES[baseLanguage(voiceLanguage({ ...ctx, language }))] : undefined);
      const stop = new AbortController();
      const answer = request("/text-to-speech/stream", {
        method: "POST",
        headers: { "api-subscription-key": credentials(), "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          model,
          language_code: `${language}-IN`,
          ...(speaker ? { speaker } : {}),
          ...(pace !== 1 ? { pace } : {}),
          output_audio_codec: "linear16",
          speech_sample_rate: ctx.sampleRate,
          // Reads numbers, dates and amounts the way people say them.
          enable_preprocessing: true,
        }),
        signal: anySignal(ctx.signal, stop.signal),
      });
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
  });
}

/** `"hi"`, `"hi-IN"` and `"HI"` are all `"hi"`. Odia is `od` or `or`, depending on who you ask. */
function baseLanguage(language: string): string {
  const base = language.toLowerCase().split("-")[0];
  return base === "or" ? "od" : base;
}

function codeFor(language: string): string {
  return `${baseLanguage(language)}-IN`;
}

function streamError(message: SarvamStreamMessage): VoiceError {
  const text = message.message ?? message.code ?? "Stream error";
  if (message.status_code && message.status_code !== 400) return new VoiceError(errorFromStatus(message.status_code, NAME).code, { provider: NAME, status: message.status_code, message: text });
  return new VoiceError(message.code === "invalid_subscription_key" ? "auth" : "provider_error", { provider: NAME, message: text });
}

/** Sarvam leaves out the times of words it could not place. Those sit where the word before them ended. */
function toWords(words: SarvamWord[] | undefined, offsetMs: number): Word[] {
  let at = offsetMs;
  return (words ?? []).map((word) => {
    const startMs = word.start == null ? at : Math.round(word.start * 1000 + offsetMs);
    const endMs = word.end == null ? startMs : Math.max(startMs, Math.round(word.end * 1000 + offsetMs));
    at = endMs;
    return { text: word.text, startMs, endMs };
  });
}

function readEnv(name: string): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.[name] || undefined;
}

interface SarvamWord {
  text: string;
  start: number | null;
  end: number | null;
}

interface SarvamTranscript {
  transcript?: string;
  language_code?: string | null;
  words?: SarvamWord[];
}

interface SarvamStreamMessage {
  event?: string;
  text?: string;
  language?: string;
  words?: SarvamWord[];
  speech_start_s?: number;
  speech_end_s?: number;
  code?: string;
  message?: string;
  is_fatal?: boolean;
  status_code?: number;
}
