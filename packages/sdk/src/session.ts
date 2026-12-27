import { decodeClip, iterateBytes, readAllBytes, StreamDecoder, type AudioInput, type AudioStream, type Encoding } from "./audio/input.ts";
import { concatPcm, msToSamples, samplesToMs } from "./audio/pcm.ts";
import { resample, Resampler } from "./audio/resample.ts";
import { isAbortError, toVoiceError, VoiceError } from "./errors.ts";
import type { AutoInput } from "./auto.ts";
import { StageSlot, type StageInput } from "./placement.ts";
import { MainSpeaker, RULES, SpeakerWatch, type Judge, type MainSpeakerOptions } from "./speaker.ts";
import { Speech, type SpeakResult, type SpeechFormat, type SynthChunk } from "./speech.ts";
import type { Transport } from "./transport.ts";
import type {
  Capabilities,
  EndOfTurnModel,
  Placement,
  PlacementEvent,
  Provider,
  ProviderContext,
  ProviderTranscript,
  StageName,
  TranscriptEvent,
  VadModel,
  VoiceIsolator,
  VoiceIsolatorStream,
  Word,
} from "./types.ts";
import { AsyncQueue, anySignal, isAsyncIterable, makeId, now, raceAbort, sleep } from "./util/async.ts";
import { Emitter } from "./util/emitter.ts";
import { isLatin, languageCode, languageOf } from "./util/languages.ts";
import { heardPrefix, SentenceChunker } from "./util/sentences.ts";
import { overheard, tellingWords, unfinished, type Overheard } from "./util/turns.ts";
import { energyVad, SpeechSegmenter } from "./vad.ts";

export interface VadOptions {
  /** Silence that ends a caller's turn. Default 700 ms. */
  silenceMs?: number;
  /** Speech must last this long to count as a turn (and to interrupt a reply). Default 200 ms. */
  minSpeechMs?: number;
  /** Speech probability threshold, 0 to 1. Default 0.5. */
  threshold?: number;
  /**
   * How much longer to wait when the caller stops in the middle of a sentence, as in "My order number is".
   * Default 1500 ms. 0 turns this off.
   */
  unfinishedMs?: number;
}

export interface SessionOptions {
  /** Your own identifier. `createSession` returns the live session with the same key, if any. */
  key?: string;
  /**
   * What the caller and the agent speak, such as `"hi"`. With several, such as `["en", "hi"]`, a conversation
   * follows the caller when they switch, and starts in the first one.
   */
  language?: string | readonly string[];
  /** Default voice for speech. Every TTS provider in the session must support voices. */
  voice?: string;
  /** Sample rate of raw audio you pass in and of audio you get back. Default 16000. */
  sampleRate?: 8000 | 16000 | 24000 | 48000;
  /** Encoding of raw audio you pass to `transcribe` and `listen`. WAV input is detected automatically. */
  encoding?: Encoding;
  /** Turn detection. `false` relies on the STT provider's own end-of-utterance detection. */
  vad?: VadOptions | false;
  /**
   * Whether caller speech cuts off a reply (barge-in). Default true: the words decide, so "okay" and the
   * agent's own voice from a loudspeaker do not stop it. `"immediate"` stops at any speech, a little sooner.
   */
  interruptions?: boolean | "immediate";
  /** Listen to the caller only, and ignore other people and televisions near them. Learns their voice as they talk. */
  mainSpeaker?: MainSpeakerOptions;
  /** Judges by the sound of a pause whether the caller has finished, on top of their words: `device.smartTurn()`. */
  endOfTurn?: EndOfTurnModel;
  /** Hard limit on how long the session stays open. */
  timeoutMs?: number;
  /** Closes the session after this long with no audio in or out. */
  idleTimeoutMs?: number;
  metadata?: Record<string, string>;
}

/** A session made of separate providers per stage. Each value may be an ordered fallback list. */
export interface Pipeline {
  stt?: StageInput;
  tts?: StageInput;
  vad?: StageInput;
}

export type SessionInput = Provider | Pipeline | AutoInput;

export interface TranscribeOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  language?: string;
}

export interface TranscribeResult {
  ok: boolean;
  text: string;
  words: Word[];
  language: string | undefined;
  durationMs: number;
  reason?: "no_speech" | "timeout" | "unsupported_audio";
  /** The provider that produced the result. */
  provider?: string;
}

export interface SpeakOptions {
  voice?: string;
  speed?: number;
  format?: SpeechFormat | "opus";
  signal?: AbortSignal;
}

export interface HistoryItem {
  role: "user" | "assistant";
  text: string;
  /** For assistant turns: the caller talked over the reply, and `text` holds only what they heard. */
  interrupted?: boolean;
}

export interface TurnContext {
  /** Aborts when the caller talks over the reply or the session closes. */
  signal: AbortSignal;
  /** Earlier turns, oldest first. Interrupted replies hold only the words the caller heard. */
  history: readonly HistoryItem[];
  session: Session;
}

export type TurnReply = string | AsyncIterable<string> | null | undefined | void;
export interface TurnHandler {
  (text: string, ctx: TurnContext): TurnReply | Promise<TurnReply>;
  /** Said when `converse` starts. The caller can talk over it like over any reply. */
  readonly greeting?: string;
}

export interface TurnMetrics {
  turn: number;
  /** Caller stopped talking → final transcript. */
  transcribeMs: number;
  /** Final transcript → first audio queued for the caller. */
  replyMs: number | undefined;
  /** Caller stopped talking → first audio queued. The number callers feel. */
  totalMs: number | undefined;
  stt: string | undefined;
  tts: string | undefined;
}

export type CloseReason = "closed" | "timeout" | "idle";

export interface SessionEvents {
  transcript: TranscriptEvent;
  interrupt: { heard: string; text: string };
  /**
   * Heard, and not treated as a turn. `"speaker"` is somebody other than the caller, with the words
   * transcribed before that was clear, if any.
   */
  ignored: { text: string; reason: "acknowledgement" | "echo" | "speaker" };
  "speech.start": { id: string; text: string };
  "speech.end": { id: string; interrupted: boolean; heard: string; text: string; durationMs: number };
  error: VoiceError;
  /** The conversation went over to another of the session's languages. */
  language: { language: string; from: string };
  close: { reason: CloseReason };
  placement: PlacementEvent;
  metrics: TurnMetrics;
}

export type SessionState = "connecting" | "open" | "closing" | "closed";

export interface StagePlacement {
  provider: string;
  placement: Placement;
  candidates: string[];
  skipped?: { provider: string; reason: string }[];
}

const OPTION_KEYS = new Set([
  "key",
  "language",
  "voice",
  "sampleRate",
  "encoding",
  "vad",
  "interruptions",
  "mainSpeaker",
  "endOfTurn",
  "timeoutMs",
  "idleTimeoutMs",
  "metadata",
]);
const SAMPLE_RATES = [8000, 16000, 24000, 48000];
/** How much audio `listen` keeps to replay when a provider fails before it has transcribed it. */
const MAX_REPLAY_MS = 60_000;
const UNFINISHED_MS = 1500;
/** A model that is still loading must not keep the caller waiting for an answer. */
const VOICE_WAIT_MS = 1000;
/** An isolator that falls this far behind the call delays every answer. */
const ISOLATOR_LAG_MS = 1000;
/** How far back to look for whoever a scrap of speech belongs to. */
const AROUND_MS = 3000;
/** Speech that starts this soon after somebody else finished may be them again. */
const AFTER_OTHER_MS = 1500;
/** How much of a pause `endOfTurn` hears. Smart Turn is less accurate with more. */
const PAUSE_HEARD_MS = 200;
/** Playback reports arrive late, and rooms echo. Speech starting this soon after a reply may still be echo. */
const ECHO_TAIL_MS = 300;
/**
 * How long to wait for words before transcribing what the caller has said so far. Doubles every time, because
 * each try is a billed request.
 */
const PROBE_LIVE_MS = 1200;
const PROBE_CLIP_MS = 500;

type Spoken = Pick<ProviderContext, "language" | "languages">;

interface ActiveSpeech {
  id: string;
  controller: AbortController;
  /** `done` once the whole sentence has been synthesized, so `end` is its real length. */
  segments: { text: string; start: number; end: number; done: boolean }[];
  started: boolean;
  interrupted: boolean;
  heard: string;
}

interface Reply {
  controller: AbortController;
  speech?: ActiveSpeech;
}

/** A reply that was playing when the caller made a sound. */
interface Overlap {
  speech: ActiveSpeech;
  /** The playback position at that moment. */
  from: number;
  /** Set when the turn ends: whether the reply was over before the caller stopped talking. */
  done?: boolean;
}

interface PlayResult {
  id: string;
  started: boolean;
  interrupted: boolean;
  text: string;
  heard: string;
  durationMs: number;
  firstAudioAt: number | undefined;
}

const registry = new Map<string, Session>();

export class Session implements AsyncDisposable {
  readonly id: string;
  readonly key: string | undefined;
  /** A name like `"deepgram"`, or the stage providers joined with `+` for a pipeline. */
  readonly provider: string;
  readonly startedAt: Date;
  readonly metadata: Readonly<Record<string, string>>;
  readonly sampleRate: number;
  readonly encoding: Encoding;
  /** What the session listens to and speaks, from the `language` option. Empty when it was not set. */
  readonly languages: readonly string[];
  readonly voice: string | undefined;

  readonly #stages: Partial<Record<StageName, StageSlot>> = {};
  readonly #emitter = new Emitter<SessionEvents>();
  readonly #closer = new AbortController();
  readonly #vadOptions: VadOptions | false;
  readonly #interruptions: boolean | "immediate";
  #speaker: MainSpeaker | undefined;
  #isolator: VoiceIsolator | undefined;
  #isolating = false;
  #endOfTurn: EndOfTurnModel | undefined;
  readonly #timeoutMs: number | undefined;
  readonly #idleTimeoutMs: number | undefined;
  readonly #skipped = new Map<StageName, { provider: string; reason: string }[]>();
  #state: SessionState = "connecting";
  #closing: Promise<void> | undefined;
  #transport: Transport | undefined;
  #conversing = false;
  #reply: Reply | undefined;
  #active: ActiveSpeech | undefined;
  #lastSpeech: { speech: ActiveSpeech; endedAt: number } | undefined;
  #carry: string | undefined;
  #history: HistoryItem[] = [];
  #turns = 0;
  #language: string | undefined;
  /** The caller has said enough to tell their language. */
  #settled = false;
  #usage = { audioInMs: 0, audioOutMs: 0, characters: 0 };
  #hardTimer: ReturnType<typeof setTimeout> | undefined;
  #idleTimer: ReturnType<typeof setTimeout> | undefined;

  private constructor(input: Provider | Pipeline, options: SessionOptions) {
    this.id = makeId("ses");
    this.key = options.key;
    this.startedAt = new Date();
    this.metadata = Object.freeze({ ...options.metadata });
    this.sampleRate = options.sampleRate ?? 16000;
    this.encoding = options.encoding ?? "pcm16";
    this.languages = Object.freeze(typeof options.language === "string" ? [options.language] : [...(options.language ?? [])]);
    this.#language = this.languages[0];
    this.voice = options.voice;
    this.#vadOptions = options.vad === false ? false : { ...options.vad };
    this.#interruptions = options.interruptions ?? true;
    this.#speaker = options.mainSpeaker && new MainSpeaker(options.mainSpeaker);
    this.#isolator = options.mainSpeaker?.isolator;
    this.#endOfTurn = options.endOfTurn;
    this.#timeoutMs = options.timeoutMs;
    this.#idleTimeoutMs = options.idleTimeoutMs;

    const emit = (event: PlacementEvent) => {
      if (event.skipped) this.#skipped.set(event.stage, event.skipped);
      this.#emitter.emit("placement", event);
    };
    const pipeline = toPipeline(input);
    for (const stage of ["vad", "stt", "tts"] as const) {
      const candidates = pipeline[stage];
      if (candidates) this.#stages[stage] = new StageSlot(stage, candidates, emit);
    }
    if (!this.#stages.stt && !this.#stages.tts) {
      throw new VoiceError("unsupported", { message: "A session needs at least a speech-to-text or a text-to-speech provider" });
    }
    this.provider = isProvider(input) ? input.name : [...new Set(this.#allProviders().map((p) => p.name))].join("+");
    validateOptions(options, this.#stages);
  }

  /** @internal Use `createSession`. */
  static async create(input: Provider | Pipeline, options: SessionOptions = {}): Promise<Session> {
    const session = new Session(input, options);
    try {
      for (const slot of Object.values(session.#stages)) await slot.init();
    } catch (error) {
      session.#state = "closed";
      throw error;
    }
    session.#state = "open";
    session.#armTimers();
    registry.set(session.id, session);
    return session;
  }

  // ---------------------------------------------------------------- state

  get state(): SessionState {
    return this.#state;
  }

  get closed(): boolean {
    return this.#state === "closing" || this.#state === "closed";
  }

  /** The language of the conversation. With several in `languages`, the one spoken last. */
  get language(): string | undefined {
    return this.#language;
  }

  /** What the session can do with the providers it is using right now. Can change after a fallback. */
  get capabilities(): Capabilities {
    const stt = this.#stages.stt?.ready ? this.#stages.stt.current : undefined;
    const tts = this.#stages.tts?.ready ? this.#stages.tts.current : undefined;
    return {
      streamingStt: !!stt?.listen && stt.capabilities.streamingStt,
      streamingTts: !!tts && tts.capabilities.streamingTts,
      speechToSpeech: this.#allProviders().some((p) => p.capabilities.speechToSpeech),
      wordTimings: !!stt?.capabilities.wordTimings,
      diarization: !!stt?.capabilities.diarization,
      // The session stops and clears its own playback, so any session that speaks can be interrupted.
      interruptions: !!tts,
      voices: !!tts?.capabilities.voices,
    };
  }

  /** Which provider each stage is using, and where it runs. */
  get placement(): Partial<Record<StageName, StagePlacement>> {
    const out: Partial<Record<StageName, StagePlacement>> = {};
    for (const [stage, slot] of Object.entries(this.#stages) as [StageName, StageSlot][]) {
      if (!slot.ready) continue;
      const skipped = this.#skipped.get(stage);
      out[stage] = {
        provider: slot.current.name,
        placement: slot.current.placement,
        candidates: slot.candidates.map((p) => p.name),
        ...(skipped ? { skipped } : {}),
      };
    }
    return out;
  }

  /** The main provider's own client or model. */
  get native(): unknown {
    const stt = this.#stages.stt?.ready ? this.#stages.stt.current : undefined;
    const tts = this.#stages.tts?.ready ? this.#stages.tts.current : undefined;
    return stt?.native ?? tts?.native;
  }

  /** Provider-specific helpers, keyed by provider name. */
  get ext(): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const p of this.#allProviders()) if (p.ext) out[p.name] = p.ext;
    return out;
  }

  get history(): readonly HistoryItem[] {
    return this.#history;
  }

  usage(): { audioInMs: number; audioOutMs: number; characters: number } {
    return {
      audioInMs: Math.round(this.#usage.audioInMs),
      audioOutMs: Math.round(this.#usage.audioOutMs),
      characters: this.#usage.characters,
    };
  }

  on<K extends keyof SessionEvents>(event: K, listener: (payload: SessionEvents[K]) => void): () => void {
    return this.#emitter.on(event, listener);
  }

  off<K extends keyof SessionEvents>(event: K, listener: (payload: SessionEvents[K]) => void): void {
    this.#emitter.off(event, listener);
  }

  // ---------------------------------------------------------------- speech to text

  /** Transcribes a whole clip. Finding no speech resolves `ok: false` instead of throwing. */
  async transcribe(audio: AudioInput, options: TranscribeOptions = {}): Promise<TranscribeResult> {
    this.#assertOpen();
    const slot = this.#requireStage("stt");
    const spoken = this.#spoken(options.language);
    const { language } = spoken;
    const fail = (reason: TranscribeResult["reason"], durationMs = 0): TranscribeResult => ({
      ok: false,
      text: "",
      words: [],
      language,
      durationMs,
      reason,
    });

    let clip: { pcm: Int16Array; sampleRate: number };
    try {
      clip = decodeClip(await readAllBytes(audio), { encoding: this.encoding, sampleRate: this.sampleRate });
    } catch (error) {
      if (VoiceError.is(error, "invalid_audio")) return fail("unsupported_audio");
      throw error;
    }
    const durationMs = samplesToMs(clip.pcm.length, clip.sampleRate);
    if (!clip.pcm.length) return fail("no_speech");
    this.#touch();
    this.#usage.audioInMs += durationMs;

    const timeout = options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined;
    const signal = anySignal(options.signal, timeout, this.#closer.signal);
    try {
      const used: { provider?: Provider } = {};
      const result = await slot.run(async (provider) => {
        used.provider = provider;
        return this.#transcribeWith(provider, clip.pcm, clip.sampleRate, spoken, signal);
      }, signal);
      const text = result.text.trim();
      if (!text) return { ...fail("no_speech", durationMs), provider: used.provider?.name };
      return {
        ok: true,
        text,
        words: result.words ?? [],
        language: spoken.languages ? (languageOf(text, spoken.languages, { hint: result.language }) ?? result.language ?? language) : (result.language ?? language),
        durationMs,
        provider: used.provider?.name,
      };
    } catch (error) {
      if (timeout?.aborted && !this.#closer.signal.aborted && !options.signal?.aborted) return fail("timeout", durationMs);
      throw this.#rethrow(error);
    }
  }

  /**
   * Streaming speech to text. Yields partial and final transcripts while audio arrives. Providers that
   * only transcribe whole clips still work: the session splits the stream at pauses and transcribes each part.
   */
  async *listen(stream: AudioStream, options: { signal?: AbortSignal; language?: string } = {}): AsyncGenerator<TranscriptEvent> {
    this.#assertOpen();
    const slot = this.#requireStage("stt");
    // Aborted when the caller stops iterating, so the input pump and provider stream shut down.
    const stop = new AbortController();
    const signal = anySignal(options.signal, this.#closer.signal, stop.signal);
    const spoken = this.#spoken(options.language);
    const decoder = new StreamDecoder({ encoding: this.encoding, sampleRate: this.sampleRate });

    // Decoded audio goes to whichever provider is current. What it has not turned into a final transcript yet
    // is kept, so that after a fallback the next provider hears those words too.
    let target = new AsyncQueue<Int16Array>();
    let unheard: { pcm: Int16Array; startMs: number }[] = [];
    let positionMs = 0;
    let inputDone = false;
    let inputError: unknown;
    const pump = (async () => {
      try {
        for await (const bytes of iterateBytes(stream)) {
          if (signal.aborted) break;
          const pcm = decoder.push(bytes);
          if (!pcm.length) continue;
          this.#touch();
          const ms = samplesToMs(pcm.length, decoder.sampleRate ?? this.sampleRate);
          this.#usage.audioInMs += ms;
          unheard.push({ pcm, startMs: positionMs });
          positionMs += ms;
          while (unheard[0].startMs < positionMs - MAX_REPLAY_MS) unheard.shift();
          target.push(pcm);
        }
      } catch (error) {
        inputError = error;
      } finally {
        inputDone = true;
        target.end(inputError);
      }
    })();

    let provider = slot.current;
    // Where in the stream the current provider started. Its own times count from there.
    let offsetMs = 0;
    try {
      for (;;) {
        try {
          const rate = decoder.sampleRate ?? this.sampleRate;
          for await (const heard of this.#listenWith(provider, target, () => decoder.sampleRate ?? rate, spoken, signal)) {
            const event = this.#withLanguage(offsetMs ? shiftEvent(heard, offsetMs) : heard, spoken);
            if (event.type === "final") {
              unheard = unheard.filter((chunk, i) => (unheard[i + 1]?.startMs ?? positionMs) > event.endMs);
            }
            this.#emitter.emit("transcript", event);
            yield event;
          }
          return;
        } catch (thrown) {
          if (signal.aborted || isAbortError(thrown) || thrown === inputError) throw this.#rethrow(thrown);
          const error = toVoiceError(thrown, provider.name) as VoiceError;
          const next = await slot.fallBack(provider, error);
          if (!next || next === provider) throw error;
          provider = next;
          const fresh = new AsyncQueue<Int16Array>();
          offsetMs = Math.round(unheard[0]?.startMs ?? positionMs);
          for (const chunk of unheard) fresh.push(chunk.pcm);
          target = fresh;
          if (inputDone) fresh.end(inputError);
        }
      }
    } finally {
      stop.abort();
      target.end();
      // The pump exits at its next chunk. Waiting here could hang on an input stream that never ends.
      void pump;
    }
  }

  // ---------------------------------------------------------------- text to speech

  /** Synthesizes speech. `text` may be a string or a stream of text, such as LLM output. */
  speak(text: string | AsyncIterable<string>, options: SpeakOptions = {}): Speech {
    this.#assertOpen();
    this.#requireStage("tts");
    const format = options.format ?? "pcm16";
    if (format === "opus") {
      throw new VoiceError("unsupported", { message: 'The SDK cannot encode "opus" yet. Use "pcm16", "wav" or "mulaw".' });
    }
    if (options.voice !== undefined && !this.capabilities.voices) {
      throw new VoiceError("unsupported", { provider: this.#stages.tts!.current.name, message: "This provider does not let you choose a voice" });
    }
    const controller = new AbortController();
    const signal = anySignal(controller.signal, options.signal, this.#closer.signal);
    return new Speech(makeId("sp"), this.#synthesize(text, { voice: options.voice, speed: options.speed }, signal), {
      sampleRate: this.sampleRate,
      format,
      controller,
    });
  }

  /**
   * Speaks into the connected transport and resolves when the caller has heard it (or talked over it).
   * Without a transport it resolves with the synthesized audio. Interpolated values are spoken as plain text.
   */
  say(strings: TemplateStringsArray, ...values: unknown[]): Promise<SpeakResult> {
    let text = "";
    strings.forEach((part, i) => {
      text += part;
      if (i < values.length) text += String(values[i]);
    });
    return this.#sayText(text);
  }

  async #sayText(text: string): Promise<SpeakResult> {
    this.#assertOpen();
    this.#requireStage("tts");
    if (!this.#transport) {
      const id = makeId("sp");
      const speech = new Speech(id, this.#synthesize(text, {}, this.#closer.signal), {
        sampleRate: this.sampleRate,
        format: "pcm16",
        controller: new AbortController(),
      });
      this.#emitter.emit("speech.start", { id, text });
      const result = await speech.then(undefined, (error) => Promise.reject(this.#rethrow(error)));
      this.#emitter.emit("speech.end", { id, interrupted: false, heard: result.text, text: result.text, durationMs: result.durationMs });
      return result;
    }
    const played = await this.#play(text, this.#closer.signal);
    return {
      ok: !played.interrupted && played.started,
      audio: new Uint8Array(0),
      durationMs: played.durationMs,
      characters: played.text.length,
      sampleRate: this.#transport?.outputSampleRate ?? this.sampleRate,
      format: "pcm16",
      text: played.heard,
    };
  }

  /** Stops the current reply now and drops queued audio. */
  interrupt(): void {
    this.#cut();
  }

  pause(): never {
    throw new VoiceError("unsupported", { provider: this.provider, message: "pause() is not supported by this session" });
  }

  resume(): never {
    throw new VoiceError("unsupported", { provider: this.provider, message: "resume() is not supported by this session" });
  }

  // ---------------------------------------------------------------- conversations

  /** Attaches audio in and out. One transport at a time; a new one can attach after the last disconnects. */
  connect(transport: Transport): void {
    this.#assertOpen();
    if (this.#transport) throw new VoiceError("unsupported", { message: "This session already has a transport" });
    this.#transport = transport;
    this.#touch();
  }

  /**
   * Runs the turn loop: listens for the caller, calls `handler` with each final transcript, and speaks
   * the reply. Resolves when the transport disconnects or the session closes.
   */
  async converse(handler?: TurnHandler): Promise<void> {
    this.#assertOpen();
    if (!handler) {
      throw new VoiceError("unsupported", {
        provider: this.provider,
        message: "converse() needs a handler unless the provider is speech-to-speech",
      });
    }
    if (this.#conversing) throw new VoiceError("unsupported", { message: "converse() is already running on this session" });
    this.#requireStage("stt");
    this.#conversing = true;
    try {
      if (this.#transport) {
        const turns = this.#runTransport(handler, this.#transport);
        // It listens from the start, so the greeting can be interrupted.
        if (handler.greeting) this.#greet(handler.greeting).catch((error) => this.#report(error));
        await turns;
        return;
      }
      const scripted = this.#stages.stt!.current.scriptedTurns?.();
      if (!scripted) {
        throw new VoiceError("unsupported", { message: "converse() needs a transport. Call session.connect(transport) first." });
      }
      if (handler.greeting) {
        const { heard } = await this.#simulate(handler.greeting, this.#closer.signal);
        this.#history.push({ role: "assistant", text: heard });
      }
      for await (const text of scripted) {
        if (this.closed) break;
        this.#follow(text);
        this.#emitter.emit("transcript", { type: "final", text, startMs: 0, endMs: 0, ...(this.languages.length > 1 ? { language: this.language } : {}) });
        await this.#respond(handler, text, now());
      }
    } finally {
      this.#conversing = false;
    }
  }

  // ---------------------------------------------------------------- lifecycle

  /** Closes the session and releases provider connections. Safe to call more than once. */
  close(): Promise<void> {
    return this.#close("closed");
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.close();
  }

  #close(reason: CloseReason): Promise<void> {
    if (this.#closing) return this.#closing;
    this.#closing = (async () => {
      this.#state = "closing";
      clearTimeout(this.#hardTimer);
      clearTimeout(this.#idleTimer);
      this.#closer.abort(new VoiceError("closed", { provider: this.provider }));
      this.#reply?.controller.abort();
      this.#active?.controller.abort();
      const transport = this.#transport;
      this.#transport = undefined;
      try {
        await transport?.close();
      } catch {
        // The transport may already be gone.
      }
      await Promise.allSettled(this.#allProviders().map(async (p) => p.close?.()));
      registry.delete(this.id);
      this.#state = "closed";
      this.#emitter.emit("close", { reason });
      this.#emitter.removeAll();
    })();
    return this.#closing;
  }

  #armTimers(): void {
    if (this.#timeoutMs) {
      this.#hardTimer = setTimeout(() => void this.#close("timeout"), this.#timeoutMs);
      unref(this.#hardTimer);
    }
    this.#touch();
  }

  #touch(): void {
    if (!this.#idleTimeoutMs || this.closed) return;
    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => void this.#close("idle"), this.#idleTimeoutMs);
    unref(this.#idleTimer);
  }

  #assertOpen(): void {
    if (this.#state !== "open") throw new VoiceError("closed", { provider: this.provider });
  }

  #rethrow(error: unknown): unknown {
    if (this.#closer.signal.aborted) return new VoiceError("closed", { provider: this.provider, cause: error });
    return error;
  }

  #requireStage(stage: StageName): StageSlot {
    const slot = this.#stages[stage];
    if (!slot) {
      const what = stage === "stt" ? "speech-to-text" : stage === "tts" ? "text-to-speech" : "voice activity detection";
      throw new VoiceError("unsupported", { provider: this.provider, message: `This session has no ${what} provider` });
    }
    return slot;
  }

  #allProviders(): Provider[] {
    const seen = new Set<Provider>();
    for (const slot of Object.values(this.#stages)) for (const p of slot.candidates) seen.add(p);
    return [...seen];
  }

  // ---------------------------------------------------------------- languages

  /** What a provider should know about the language of a call. */
  #spoken(only?: string): Spoken {
    if (only !== undefined || this.languages.length < 2) return { language: only ?? this.language };
    return { language: this.language, languages: this.languages };
  }

  #withLanguage(event: TranscriptEvent, { languages, language: current }: Spoken): TranscriptEvent {
    if (!languages || event.type !== "final") return event;
    const language = languageOf(event.text, languages, { hint: event.language, current });
    return language ? { ...event, language } : event;
  }

  /** Goes over to the language the caller speaks now, once they have said more than "okay" or "thank you" in it. */
  #follow(text: string, hint?: string): void {
    if (this.languages.length < 2) return;
    const words = tellingWords(text);
    if (!words) return;
    const language = languageOf(text, this.languages, { hint, current: this.language });
    if (!language) return;
    // People drop a few English words into any language, but rarely the other way around.
    if (language !== this.language && this.#settled && words < (isLatin(language) ? 3 : 2)) return;
    this.#settled = true;
    this.#switchTo(language);
  }

  /**
   * The voice follows what the agent writes, because the caller may ask for the other language in this one.
   * Within a reply it never goes back to a Latin language: most voices read a few English words well.
   */
  #languageOfReply(text: string, current: string | undefined, first: boolean): string | undefined {
    if (this.languages.length < 2) return current;
    const language = languageOf(text, this.languages, { current });
    if (!language || language === current) return current;
    return isLatin(language) && !(first && tellingWords(text) >= 3) ? current : language;
  }

  #switchTo(language: string): void {
    const from = this.#language;
    if (!from || from === language) return;
    this.#language = language;
    this.#emitter.emit("language", { language, from });
  }

  // ---------------------------------------------------------------- stage plumbing

  async #transcribeWith(
    provider: Provider,
    pcm: Int16Array,
    rate: number,
    spoken: Spoken,
    signal: AbortSignal,
  ): Promise<ProviderTranscript> {
    const target = pickRate(provider.sampleRates?.input, rate);
    const audio = resample(pcm, rate, target);
    const ctx: ProviderContext = { signal, sampleRate: target, encoding: "pcm16", ...spoken };
    if (provider.transcribe) return raceAbort(provider.transcribe(audio, ctx), signal);
    // A provider with only `listen`: stream the clip and join the finals.
    const parts: string[] = [];
    const words: Word[] = [];
    let language: string | undefined;
    async function* once() {
      yield audio;
    }
    for await (const event of provider.listen!(once(), ctx)) {
      if (event.type === "final" && event.text.trim()) {
        parts.push(event.text.trim());
        if (event.words) words.push(...event.words);
        language ??= event.language;
      }
    }
    return { text: parts.join(" "), words, language };
  }

  /** Streams audio into a provider, or segments it at pauses for providers that only transcribe clips. */
  async *#listenWith(
    provider: Provider,
    source: AsyncIterable<Int16Array>,
    sourceRate: () => number,
    spoken: Spoken,
    signal: AbortSignal,
  ): AsyncGenerator<TranscriptEvent> {
    if (provider.listen) {
      const target = pickRate(provider.sampleRates?.input, sourceRate());
      let resampler: Resampler | undefined;
      async function* converted() {
        for await (const pcm of source) {
          resampler ??= new Resampler(sourceRate(), target);
          yield resampler.process(pcm);
        }
      }
      yield* provider.listen(converted(), { signal, sampleRate: target, encoding: "pcm16", ...spoken });
      return;
    }
    const model = await this.#vadModel(signal);
    const segmenter = new SpeechSegmenter(model, this.#vadOptions || {});
    let toVad: Resampler | undefined;
    let buffer: Int16Array[] = [];
    let preroll: Int16Array[] = [];
    let offset = 0;
    let startSample = 0;
    const prerollSamples = msToSamples(400, model.sampleRate);
    const transcribe = async (chunks: Int16Array[], start: number): Promise<TranscriptEvent | undefined> => {
      const pcm = concatPcm(chunks);
      const result = await this.#transcribeWith(provider, pcm, model.sampleRate, spoken, signal);
      const text = result.text.trim();
      if (!text) return undefined;
      return {
        type: "final",
        text,
        startMs: samplesToMs(start, model.sampleRate),
        endMs: samplesToMs(start + pcm.length, model.sampleRate),
        ...(result.words?.length ? { words: result.words } : {}),
        ...(result.language ? { language: result.language } : {}),
      };
    };
    for await (const chunk of source) {
      toVad ??= new Resampler(sourceRate(), model.sampleRate);
      const pcm = toVad.process(chunk);
      if (segmenter.speaking) buffer.push(pcm);
      else {
        preroll.push(pcm);
        preroll = keepLast(preroll, prerollSamples);
      }
      const before = offset;
      offset += pcm.length;
      for (const event of await segmenter.push(pcm)) {
        if (event.type === "start") {
          startSample = Math.max(0, before - sum(preroll) + pcm.length);
          buffer = preroll;
          preroll = [];
        } else {
          const result = await transcribe(buffer, startSample);
          buffer = [];
          if (result) yield result;
        }
      }
    }
    if (buffer.length) {
      const result = await transcribe(buffer, startSample);
      if (result) yield result;
    }
  }

  async #vadModel(signal: AbortSignal): Promise<VadModel> {
    const slot = this.#stages.vad;
    if (!slot) return energyVad();
    return slot.run(async (provider) => provider.vad!({ signal }), signal);
  }

  async *#synthesize(
    source: string | AsyncIterable<string>,
    options: { voice?: string; speed?: number; onSentenceDone?: (index: number) => void; onLanguage?: (language: string) => void },
    signal: AbortSignal,
  ): AsyncGenerator<SynthChunk> {
    const slot = this.#requireStage("tts");
    const spoken = this.#spoken();
    let index = 0;
    for await (const segment of segmentText(source, signal)) {
      if (signal.aborted) return;
      this.#usage.characters += segment.length;
      const language = this.#languageOfReply(segment, spoken.language, index === 0);
      if (language !== spoken.language) {
        spoken.language = language;
        options.onLanguage?.(language!);
      }
      let provider = slot.current;
      let emitted = false;
      for (;;) {
        try {
          const rate = pickRate(provider.sampleRates?.output, this.sampleRate);
          const resampler = new Resampler(rate, this.sampleRate);
          const output = provider.speak!(segment, {
            signal,
            sampleRate: rate,
            encoding: "pcm16",
            ...spoken,
            voice: options.voice ?? this.voice,
            speed: options.speed,
          });
          if (isAsyncIterable<Int16Array>(output)) {
            for await (const pcm of output) {
              if (signal.aborted) return;
              const converted = resampler.process(pcm);
              if (!converted.length) continue;
              emitted = true;
              this.#countOut(converted.length);
              yield { pcm: converted, text: segment, index };
            }
          } else {
            const converted = resampler.process(await raceAbort(Promise.resolve(output), signal));
            emitted = true;
            this.#countOut(converted.length);
            yield { pcm: converted, text: segment, index };
          }
          options.onSentenceDone?.(index);
          break;
        } catch (thrown) {
          if (signal.aborted || isAbortError(thrown)) return;
          const error = toVoiceError(thrown, provider.name) as VoiceError;
          if (error.code === "closed" || error.code === "invalid_audio") throw error;
          const next = await slot.fallBack(provider, error);
          if (!next || next === provider) throw error;
          if (emitted) {
            // Part of this sentence already played; carry on with the next sentence on the new provider.
            this.#emitter.emit("error", error);
            break;
          }
          provider = next;
        }
      }
      index++;
    }
  }

  #countOut(samples: number): void {
    this.#usage.audioOutMs += (samples / this.sampleRate) * 1000;
    this.#touch();
  }

  // ---------------------------------------------------------------- playback and turns

  async #play(source: string | AsyncIterable<string>, signal: AbortSignal, reply?: Reply): Promise<PlayResult> {
    const transport = this.#transport!;
    const speech: ActiveSpeech = {
      id: makeId("sp"),
      controller: new AbortController(),
      segments: [],
      started: false,
      interrupted: false,
      heard: "",
    };
    if (reply) reply.speech = speech;
    this.#active = speech;
    const combined = anySignal(speech.controller.signal, signal);
    const toTransport = new Resampler(this.sampleRate, transport.outputSampleRate);
    let firstAudioAt: number | undefined;
    let total = 0;
    const onSentenceDone = (index: number) => {
      const segment = speech.segments[index];
      if (segment) segment.done = true;
    };
    try {
      for await (const chunk of this.#synthesize(source, { onSentenceDone, onLanguage: (language) => this.#switchTo(language) }, combined)) {
        if (combined.aborted) break;
        const pcm = toTransport.process(chunk.pcm);
        if (!pcm.length) continue;
        const position = transport.written();
        const segment = (speech.segments[chunk.index] ??= { text: chunk.text, start: position, end: position, done: false });
        if (!speech.started) {
          speech.started = true;
          firstAudioAt = now();
          this.#emitter.emit("speech.start", { id: speech.id, text: chunk.text });
        }
        transport.play(pcm);
        total += pcm.length;
        segment.end = transport.written();
      }
      const last = speech.segments.at(-1);
      if (last && !combined.aborted) await transport.waitForPlayback(last.end, combined);
    } catch (error) {
      if (!combined.aborted && !isAbortError(error)) this.#emitter.emit("error", toVoiceError(error, this.provider) as VoiceError);
    } finally {
      if (this.#active === speech) this.#active = undefined;
      if (speech.started) this.#lastSpeech = { speech, endedAt: now() };
    }
    const text = speech.segments.map((s) => s.text).filter(Boolean).join(" ");
    const heard = speech.interrupted ? speech.heard : text;
    const durationMs = samplesToMs(speech.interrupted ? Math.min(total, sumHeard(speech, transport)) : total, transport.outputSampleRate);
    if (speech.started) {
      this.#emitter.emit("speech.end", { id: speech.id, interrupted: speech.interrupted, heard, text, durationMs });
    }
    return { id: speech.id, started: speech.started, interrupted: speech.interrupted, text, heard, durationMs, firstAudioAt };
  }

  /** Barge-in: stop the reply, drop queued audio, and remember what the caller actually heard. */
  #cut(): void {
    const reply = this.#reply;
    const speech = this.#active;
    if (!reply && !speech) return;
    if (speech && !speech.interrupted) {
      const transport = this.#transport;
      const played = transport ? transport.played() : 0;
      speech.interrupted = true;
      speech.heard = heardText(speech.segments, played, transport?.outputSampleRate ?? this.sampleRate);
      speech.controller.abort();
      transport?.clear();
      this.#emitter.emit("interrupt", {
        heard: speech.heard,
        text: speech.segments.map((s) => s.text).filter(Boolean).join(" "),
      });
    }
    reply?.controller.abort();
  }

  async #respond(handler: TurnHandler, text: string, endedAt: number, transcriptAt = now()): Promise<void> {
    const turn = ++this.#turns;
    const said = this.#carry ? `${this.#carry} ${text}`.trim() : text;
    this.#carry = undefined;
    const reply: Reply = { controller: new AbortController() };
    this.#reply = reply;
    const signal = anySignal(reply.controller.signal, this.#closer.signal);
    const metrics = (firstAudioAt?: number) =>
      this.#emitter.emit("metrics", {
        turn,
        transcribeMs: Math.round(transcriptAt - endedAt),
        replyMs: firstAudioAt === undefined ? undefined : Math.round(firstAudioAt - transcriptAt),
        totalMs: firstAudioAt === undefined ? undefined : Math.round(firstAudioAt - endedAt),
        stt: this.#stages.stt?.current.name,
        tts: this.#stages.tts?.ready ? this.#stages.tts.current.name : undefined,
      });
    try {
      let output: TurnReply;
      try {
        output = await raceAbort(Promise.resolve(handler(said, { signal, history: this.#history.slice(), session: this })), signal);
      } catch (error) {
        if (signal.aborted) {
          // The caller kept talking before the reply started; answer both parts together next turn.
          if (!this.closed) this.#carry = said;
          return;
        }
        this.#history.push({ role: "user", text: said });
        this.#emitter.emit("error", new VoiceError("provider_error", { message: "The turn handler threw", cause: error }));
        return;
      }
      if (output === undefined || output === null || output === "" || !this.#stages.tts) {
        this.#history.push({ role: "user", text: said });
        metrics();
        return;
      }
      const played = this.#transport ? await this.#play(output, signal, reply) : await this.#simulate(output, signal);
      if (!played.started && signal.aborted) {
        if (!this.closed) this.#carry = said;
        return;
      }
      this.#history.push({ role: "user", text: said });
      this.#history.push(
        played.interrupted ? { role: "assistant", text: played.heard, interrupted: true } : { role: "assistant", text: played.text },
      );
      metrics(played.firstAudioAt);
    } finally {
      if (this.#reply === reply) this.#reply = undefined;
    }
  }

  /** Without a transport (scripted mock conversations), synthesize the reply and report it as played. */
  async #simulate(output: string | AsyncIterable<string>, signal: AbortSignal): Promise<PlayResult> {
    const id = makeId("sp");
    let started = false;
    let firstAudioAt: number | undefined;
    let samples = 0;
    const texts: string[] = [];
    for await (const chunk of this.#synthesize(output, { onLanguage: (language) => this.#switchTo(language) }, signal)) {
      texts[chunk.index] = chunk.text;
      samples += chunk.pcm.length;
      if (!started) {
        started = true;
        firstAudioAt = now();
        this.#emitter.emit("speech.start", { id, text: chunk.text });
      }
    }
    const text = texts.filter(Boolean).join(" ");
    const durationMs = samplesToMs(samples, this.sampleRate);
    if (started) this.#emitter.emit("speech.end", { id, interrupted: false, heard: text, text, durationMs });
    return { id, started, interrupted: false, text, heard: text, durationMs, firstAudioAt };
  }

  async #runTransport(handler: TurnHandler, transport: Transport): Promise<void> {
    const slot = this.#stages.stt!;
    try {
      if (this.#vadOptions === false) {
        await this.#runEndpointed(handler, transport, slot);
        return;
      }
      const model = await this.#vadModel(this.#closer.signal);
      const segmenter = new SpeechSegmenter(model, this.#vadOptions);
      const rate = model.sampleRate;
      const toVad = new Resampler(transport.inputSampleRate, rate);
      const prerollSamples = msToSamples(300 + (this.#vadOptions.minSpeechMs ?? 200), rate);
      /** The same sound before other voices were removed from it, which is what the caller is recognized by. */
      const toWatch = new Resampler(transport.inputSampleRate, rate);
      let preroll: Heard[] = [];
      let around: Int16Array[] = [];
      let turn: CallerTurn | undefined;
      let stretch: Stretch | undefined;
      /** When somebody else last stopped talking. */
      let otherAt = -Infinity;
      let afterOther = false;
      /** What the caller has said since the last answer, for `endOfTurn`. */
      let unanswered: CallerTurn[] = [];
      void this.#ready();
      let queue: Promise<void> = Promise.resolve();
      let latest = 0;
      let resumed = () => {};
      const unfinishedMs = this.#vadOptions.unfinishedMs ?? UNFINISHED_MS;
      const silenceMs = this.#vadOptions.silenceMs ?? 700;

      const begin = (audio: Int16Array[], vouched: boolean) => {
        const over = this.#overlap();
        const held = !!this.#interruptions && over !== undefined && over.speech === this.#active;
        turn = new CallerTurn(this, slot, rate, audio, ++latest, over, held, vouched);
        if (this.#interruptions && !held) {
          if (vouched) this.#cut();
          else turn.wanted = true;
        }
        resumed();
      };
      const finish = (finished: CallerTurn, voice: Promise<void> | undefined) => {
        const endedAt = now();
        finished.end();
        // Settled now, because a transcript can take seconds to arrive.
        if (finished.over) finished.over.done = this.#overBefore(finished.over.speech, endedAt - silenceMs);
        unanswered.push(finished);
        const pause = finished.other ? undefined : this.#pauseEndsTurn(concatPcm(unanswered.flatMap((t) => (t.other ? [] : t.audio))), rate, silenceMs);
        // Judged right away: the queue is still busy with the reply this turn may have to stop.
        const judged = Promise.resolve(voice)
          .then(() => {
            if (finished.other) return this.#ignore(true, finished.heard, "speaker");
            this.#vouch(finished);
            return finished.result.then((result) => this.#judgeTurn(finished, result));
          })
          .catch((error: unknown) => {
            if (!this.closed && !isAbortError(error)) this.#emitter.emit("error", toVoiceError(error, slot.current.name) as VoiceError);
            return undefined;
          });
        queue = queue.then(async () => {
          const result = await judged;
          if (this.closed) return;
          const transcriptAt = now();
          if (!result) {
            unanswered = unanswered.filter((t) => t !== finished);
            // Only a noise, but it stopped a reply that had not started. Answer what was asked before it.
            if (this.#carry && finished.seq === latest) await this.#respond(handler, "", endedAt, transcriptAt);
            return;
          }
          const { text } = result;
          this.#follow(text, result.language);
          this.#emitter.emit("transcript", {
            type: "final",
            text,
            startMs: 0,
            endMs: Math.round(samplesToMs(finished.samples, rate)),
            ...(result.words?.length ? { words: result.words } : {}),
            ...(this.languages.length > 1 ? { language: this.language } : {}),
          });
          const merges = () => finished.seq < latest;
          const said = this.#carry ? `${this.#carry} ${text}` : text;
          const incomplete = unfinishedMs > 0 && (unfinished(said, this.language) || (await pause) === false);
          if (incomplete && !merges()) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            await new Promise<void>((resolve) => {
              resumed = resolve;
              timer = setTimeout(resolve, unfinishedMs);
            });
            clearTimeout(timer);
            if (this.closed) return;
          }
          // The caller has started another turn already: merge instead of answering half a sentence.
          if ((this.#interruptions || incomplete) && merges()) {
            this.#carry = said;
            return;
          }
          unanswered = unanswered.filter((t) => t.seq > finished.seq);
          await this.#respond(handler, text, endedAt, transcriptAt);
        });
      };
      /** Turns begin and end where the voice changes, also when nobody pauses. */
      const onVoice = (from: Stretch, who: "caller" | "other", at: number) => {
        const current = from.turn;
        if (who === "caller") {
          if (current) return this.#vouch(current);
          if (from !== stretch) return;
          begin(from.since(at), true);
          from.turn = turn;
          from.turnAt = at;
        } else if (current) {
          from.turn = undefined;
          const spoke = at - from.turnAt;
          if (current.vouched && spoke > 0 && at > 0) current.keep(spoke);
          else current.drop();
          // A stretch that is over has finished its turn already.
          if (turn !== current) return;
          turn = undefined;
          finish(current, undefined);
        }
      };

      for await (const heard of this.#isolate(transport)) {
        if (this.closed) break;
        this.#touch();
        this.#usage.audioInMs += samplesToMs(heard.pcm.length, transport.inputSampleRate);
        const pcm = toVad.process(heard.pcm);
        const chunk = { pcm, raw: heard.raw === heard.pcm ? pcm : toWatch.process(heard.raw) };
        if (this.#isolating) around = keepLast([...around, chunk.raw], msToSamples(AROUND_MS, rate));
        stretch?.push(chunk);
        if (turn) turn.push(pcm);
        else if (!stretch) {
          preroll.push(chunk);
          let extra = preroll.reduce((n, { pcm }) => n + pcm.length, 0) - prerollSamples;
          while (preroll.length > 1 && extra >= preroll[0].pcm.length) extra -= preroll.shift()!.pcm.length;
        }
        for (const event of await segmenter.push(pcm)) {
          if (event.type === "start") {
            const speaker = this.#speaker;
            begin(preroll.map(({ pcm }) => pcm), !speaker?.known);
            afterOther = now() - otherAt < AFTER_OTHER_MS;
            if (speaker) {
              const over = turn!.over;
              const current: Stretch = new Stretch(rate, turn!, (audio, isolated) => this.#sameVoice(audio, !over && !this.#overlap(), isolated), () => speaker.known, (who, at) => onVoice(current, who, at), speaker.rules);
              current.watch.recall(concatPcm(around).slice(0, -preroll.reduce((n, { raw }) => n + raw.length, 0)));
              for (const chunk of preroll) current.push(chunk);
              stretch = current;
            }
            preroll = [];
          } else {
            const ended = stretch;
            const finished = turn;
            stretch = turn = undefined;
            if (finished) {
              const endedAt = now();
              const voice = ended?.watch.end(afterOther).then(() => {
                if (ended.watch.who === "other") otherAt = endedAt;
              });
              finish(finished, voice && Promise.race([voice, sleep(VOICE_WAIT_MS)]));
            } else {
              // Without a turn, somebody else had the last word.
              ended?.watch.close();
              otherAt = now();
            }
          }
        }
      }
      stretch?.watch.close();
      turn?.cancel();
      resumed();
      this.#reply?.controller.abort();
      this.#active?.controller.abort();
      await queue;
      await model.close?.();
    } finally {
      if (this.#transport === transport) this.#transport = undefined;
    }
  }

  /** Loads the models that listen along, so the first turn does not have to wait for them. */
  async #ready(): Promise<void> {
    await Promise.all([
      this.#speaker?.preload()?.catch((error) => this.#giveUp("mainSpeaker", error)),
      this.#endOfTurn?.preload?.().catch((error) => this.#giveUp("endOfTurn", error)),
    ]);
  }

  /** The sound of the call without other people's voices, if there is an isolator. */
  async *#isolate(transport: Transport): AsyncGenerator<Heard> {
    let stream: VoiceIsolatorStream | undefined;
    // Until the model is loaded, the call goes on with everybody in it.
    void this.#isolator?.open().then(
      (opened) => (this.closed ? opened.close?.() : (stream = opened)),
      (error) => this.#giveUp("mainSpeaker.isolator", error),
    );
    const rate = transport.inputSampleRate;
    const toModel = new Resampler(rate, 16000);
    const back = new Resampler(16000, rate);
    let raw: Int16Array = new Int16Array(0);
    let behindMs = 0;
    let taught: Int16Array | undefined;
    try {
      for await (const chunk of transport.input) {
        raw = raw.length ? concatPcm([raw, chunk]) : chunk;
        this.#isolating = !!stream && !!this.#isolator;
        if (stream && this.#isolator) {
          const startedAt = performance.now();
          const voice = this.#speaker?.voice(now(), this.#agentAt());
          if (voice !== taught) {
            taught = voice;
            stream.enroll(voice).catch((error) => this.#giveUp("mainSpeaker.isolator", error));
          }
          try {
            const isolated = back.process(await stream.process(toModel.process(chunk)));
            behindMs = Math.max(0, behindMs + performance.now() - startedAt - samplesToMs(chunk.length, rate));
            if (behindMs > ISOLATOR_LAG_MS) this.#giveUp("mainSpeaker.isolator", new Error("this computer is too slow for it"));
            const pcm = isolated.subarray(0, raw.length);
            if (pcm.length) yield { pcm, raw: raw.subarray(0, pcm.length) };
            raw = raw.slice(pcm.length);
            continue;
          } catch (error) {
            this.#giveUp("mainSpeaker.isolator", error);
          }
        }
        yield { pcm: raw, raw };
        raw = new Int16Array(0);
      }
    } finally {
      stream?.close?.();
    }
  }

  /** The call goes on without a model that fails: everybody is the caller again, or only the words decide. */
  #giveUp(option: "mainSpeaker" | "mainSpeaker.isolator" | "endOfTurn", cause: unknown): void {
    if (!{ mainSpeaker: this.#speaker, "mainSpeaker.isolator": this.#isolator, endOfTurn: this.#endOfTurn }[option]) return;
    if (option === "mainSpeaker") this.#speaker = this.#isolator = undefined;
    else if (option === "mainSpeaker.isolator") this.#isolator = undefined;
    else this.#endOfTurn = undefined;
    const reason = cause instanceof Error ? cause.message : String(cause);
    this.#report(new VoiceError(cause instanceof VoiceError ? cause.code : "provider_error", { cause, message: `${option} stopped working and is off for the rest of the call: ${reason}` }));
  }

  /** When the agent last talked. */
  #agentAt(): number {
    return this.#active ? now() : (this.#lastSpeech?.endedAt ?? 0);
  }

  async #sameVoice(audio: Int16Array, learn: boolean, isolated?: Int16Array): Promise<number> {
    if (!this.#speaker) return 1;
    try {
      const judge = (pcm: Int16Array, learn: boolean) => this.#speaker!.judge(pcm, { learn, now: now(), agentAt: this.#agentAt() });
      let margin = await judge(audio, learn);
      if (!this.#isolating) return margin;
      // Most of the others are gone already, so the caller gets the benefit of the doubt.
      const { isolated: easier } = this.#speaker?.rules ?? RULES.relaxed;
      margin += easier;
      // Somebody who talks over the caller hides their voice. Without them it may be recognized.
      if (margin < 0 && isolated && this.#speaker?.known) margin = Math.max(margin, (await judge(isolated, false)) + easier);
      return margin;
    } catch (error) {
      this.#giveUp("mainSpeaker", error);
      return 1;
    }
  }

  /** Whether the pause at the end of `audio` ends the turn, as far as `endOfTurn` can tell in time. */
  async #pauseEndsTurn(audio: Int16Array, rate: number, silenceMs: number): Promise<boolean | undefined> {
    if (!this.#endOfTurn) return undefined;
    const end = audio.length - msToSamples(Math.max(0, silenceMs - PAUSE_HEARD_MS), rate);
    const recent = resample(audio.subarray(Math.max(0, end - msToSamples(8000, rate)), end), rate, 16000);
    try {
      return await Promise.race([this.#endOfTurn.finished(recent).then((p) => p >= 0.5), sleep(VOICE_WAIT_MS).then(() => undefined)]);
    } catch (error) {
      this.#giveUp("endOfTurn", error);
      return undefined;
    }
  }

  /** `vad: false`: the STT provider decides where turns end. */
  async #runEndpointed(handler: TurnHandler, transport: Transport, slot: StageSlot): Promise<void> {
    const provider = slot.current;
    if (!provider.listen) {
      throw new VoiceError("unsupported", {
        provider: provider.name,
        message: "vad: false needs a provider with streaming speech-to-text",
      });
    }
    const source = async function* (this: Session) {
      for await (const chunk of transport.input) {
        this.#touch();
        this.#usage.audioInMs += samplesToMs(chunk.length, transport.inputSampleRate);
        yield chunk;
      }
    }.call(this);
    let queue: Promise<void> = Promise.resolve();
    let over: Overlap | undefined;
    for await (const event of this.#listenWith(provider, source, () => transport.inputSampleRate, this.#spoken(), this.#closer.signal)) {
      const final = event.type === "final";
      let text = event.text.trim();
      if (text) over ??= this.#overlap();
      if (text && over) {
        const judged = this.#judge(over, text, final);
        if (final) over = undefined;
        if (judged.kind !== "speech") {
          if (judged.kind !== "unsure") this.#ignore(final, text, judged.kind);
          continue;
        }
        text = judged.text;
      }
      if (final && text) this.#follow(text, event.language);
      const language = final && this.languages.length > 1 ? { language: this.language } : {};
      this.#emitter.emit("transcript", { ...event, ...(text === event.text.trim() ? {} : { text }), ...language });
      if (text && this.#interruptions) this.#cut();
      if (final && text) {
        const endedAt = now();
        queue = queue.then(() => this.#respond(handler, text, endedAt, endedAt));
      }
    }
    this.#reply?.controller.abort();
    await queue;
  }

  /** @internal Used by CallerTurn. */
  _transcribeTurn(slot: StageSlot, pcm: Int16Array, rate: number, signal: AbortSignal): Promise<ProviderTranscript> {
    return slot.run((provider) => this.#transcribeWith(provider, pcm, rate, this.#spoken(), signal), signal);
  }

  /** @internal Used by CallerTurn. */
  _listenTurn(provider: Provider, audio: AsyncIterable<Int16Array>, rate: number, signal: AbortSignal): AsyncIterable<TranscriptEvent> {
    return this.#listenWith(provider, audio, () => rate, this.#spoken(), signal);
  }

  /** @internal Used by CallerTurn. */
  _partial(turn: CallerTurn, event: TranscriptEvent): void {
    // Not shown before it is clear that these are the caller's words.
    if (!turn.over) return void (turn.vouched && this.#emitter.emit("transcript", event));
    const judged = this.#judge(turn.over, event.text, false);
    if (judged.kind === "speech") this.#release(turn);
    // Shown once it is clear that these are the caller's words, and that they want an answer.
    if (!turn.held && turn.vouched && judged.kind !== "echo") {
      this.#emitter.emit("transcript", judged.kind === "speech" ? { ...event, text: judged.text } : event);
    }
  }

  /** @internal Used by CallerTurn: judges a clip of the turn so far. An error counts as speech. */
  _probed(turn: CallerTurn, text: string | undefined): void {
    if (text === undefined || this.#judge(turn.over!, text, false).kind === "speech") this.#release(turn);
  }

  // ---------------------------------------------------------------- talking over the agent

  /** The reply that is playing, or stopped so recently that a microphone may still pick it up. */
  #overlap(): Overlap | undefined {
    if (this.#interruptions === "immediate" || !this.#transport) return undefined;
    const last = this.#lastSpeech && now() - this.#lastSpeech.endedAt < ECHO_TAIL_MS ? this.#lastSpeech.speech : undefined;
    const speech = this.#active?.started ? this.#active : last;
    return speech && { speech, from: this.#transport.played() };
  }

  #overBefore(speech: ActiveSpeech, time: number): boolean {
    return this.#active !== speech && !(this.#lastSpeech?.speech === speech && this.#lastSpeech.endedAt > time);
  }

  #judge({ speech, from, done }: Overlap, text: string, final: boolean): Overheard {
    const rate = this.#transport?.outputSampleRate ?? this.sampleRate;
    const played = this.#transport?.played() ?? from;
    // Speech is noticed a little after it starts, and playback is reported a little after it is heard.
    const said = speech.segments.filter((s) => s && s.end >= from - msToSamples(2000, rate) && s.start <= played + msToSamples(500, rate));
    const asked = said.some((s) => {
      const near = s.start + (s.end - s.start) * 0.7;
      return s.done && near <= from && /[?？؟]["'”’)]*$/.test(s.text);
    });
    return overheard(text, { agent: said.map((s) => s.text).join(" "), asked, agentDone: done ?? this.#overBefore(speech, now()), final });
  }

  /** The caller wants the floor. */
  #release(turn: CallerTurn): void {
    if (!turn.held) return;
    if (!turn.vouched) {
      turn.wanted = true;
      return;
    }
    turn.held = false;
    if (!this.#interruptions) return;
    turn.stopped = true;
    this.#cut();
  }

  /** The voice is the caller's, or cannot be told apart. */
  #vouch(turn: CallerTurn): void {
    if (turn.vouched) return;
    turn.vouched = true;
    if (!turn.wanted) return;
    if (turn.held) this.#release(turn);
    else this.#cut();
  }

  #ignore(final: boolean, text: string, reason: "acknowledgement" | "echo" | "speaker"): undefined {
    if (final) this.#emitter.emit("ignored", { text, reason });
  }

  /** What a finished turn asks for, or nothing. */
  #judgeTurn(turn: CallerTurn, result: ProviderTranscript): ProviderTranscript | undefined {
    const text = result.text.trim();
    if (!text) return undefined;
    if (!turn.over) return { ...result, text };
    const judged = this.#judge(turn.over, text, true);
    // A shortened text had some of the agent's voice in it.
    this.#speaker?.settle(judged.kind === "speech" && judged.text === text);
    if (judged.kind === "speech") {
      this.#release(turn);
      // Word times still cover the whole turn, so they only fit an unshortened text.
      return judged.text === text ? { ...result, text } : { text: judged.text, language: result.language };
    }
    // The reply has stopped for this turn already, so silence would leave the caller hanging.
    if (judged.kind === "acknowledgement" && turn.stopped) return { ...result, text };
    if (judged.kind !== "unsure") this.#ignore(true, text, judged.kind);
    return undefined;
  }

  /** The language model should know how the conversation started, and how much of it was heard. */
  async #greet(greeting: string): Promise<void> {
    const { ok, text } = await this.#sayText(greeting);
    if (text) this.#history.push(ok ? { role: "assistant", text } : { role: "assistant", text, interrupted: true });
  }

  #report(error: unknown): void {
    if (!this.closed && !isAbortError(error)) this.#emitter.emit("error", toVoiceError(error, this.provider) as VoiceError);
  }

  /** @internal Used by `agent`, which goes on talking after an error. */
  _report(error: VoiceError): void {
    this.#report(error);
  }

  /** @internal */
  get _closeSignal(): AbortSignal {
    return this.#closer.signal;
  }
}

/** One caller turn: buffers its audio and, when the provider streams, transcribes while the caller talks. */
class CallerTurn {
  readonly seq: number;
  readonly result: Promise<ProviderTranscript>;
  /** The reply this turn talks over, if any. */
  readonly over: Overlap | undefined;
  /** That reply is still playing, because it is not clear yet that the caller wants to stop it. */
  held = false;
  /** This turn stopped that reply. */
  stopped = false;
  /** Whether this counts as the caller's voice. False while `mainSpeaker` has not heard enough. */
  vouched: boolean;
  /** This turn stops the agent once its voice is vouched for. */
  wanted = false;
  /** Somebody else is talking. */
  other = false;
  /** The words so far. */
  heard = "";
  #kept = false;
  #done = false;
  #words = false;
  #chunks: Int16Array[] = [];
  #queue: AsyncQueue<Int16Array> | undefined;
  #resolveEnd!: () => void;
  readonly #ended = new Promise<void>((resolve) => (this.#resolveEnd = resolve));
  readonly #controller = new AbortController();

  constructor(session: Session, slot: StageSlot, rate: number, preroll: Int16Array[], seq: number, over: Overlap | undefined, held: boolean, vouched = true) {
    this.seq = seq;
    this.over = over;
    this.held = held;
    this.vouched = vouched;
    this.#chunks.push(...preroll);
    const signal = anySignal(this.#controller.signal, session._closeSignal);
    const provider = slot.current;
    const streaming = !!provider.listen && (typeof provider.turnMode === "function" ? provider.turnMode({ languages: session.languages.length > 1 ? session.languages : undefined }) : (provider.turnMode ?? "stream")) === "stream";
    if (streaming) {
      this.#queue = new AsyncQueue<Int16Array>();
      for (const chunk of preroll) this.#queue.push(chunk);
    }
    this.result = (async () => {
      if (this.#queue) {
        try {
          const parts: string[] = [];
          const words: Word[] = [];
          let language: string | undefined;
          let longest = 0;
          for await (const event of session._listenTurn(provider, this.#queue, rate, signal)) {
            if (event.type === "partial") {
              this.#words ||= !!event.text.trim();
              this.heard = [...parts, event.text].join(" ").trim();
              session._partial(this, { ...event, text: this.heard });
            } else if (event.text.trim()) {
              this.#words = true;
              parts.push(event.text.trim());
              this.heard = parts.join(" ");
              // Some providers finish a phrase without a partial first. A caller who goes on talking still stops the reply.
              if (this.held && !this.#done) session._probed(this, parts.join(" "));
              if (event.words) words.push(...event.words);
              if (event.language && event.text.length > longest) {
                language = event.language;
                longest = event.text.length;
              }
            }
          }
          // The live transcript also has the words of whoever talked after the caller.
          if (!this.#kept) return { text: parts.join(" "), words, language };
        } catch (error) {
          if (signal.aborted) throw error;
          // Kept audio is transcribed again anyway.
          if (!this.#kept)
          // Streaming failed partway: transcribe the whole turn with the fallback chain instead.
          await slot.fallBack(provider, toVoiceError(error, provider.name) as VoiceError);
          await this.#ended;
        }
      } else {
        await this.#ended;
      }
      return session._transcribeTurn(slot, concatPcm(this.#chunks), rate, signal);
    })();
    this.result.catch(() => {});
    if (held) void this.#probe(session, slot, rate, signal, streaming ? PROBE_LIVE_MS : PROBE_CLIP_MS);
  }

  /** Without a live transcript, the words so far come from transcribing the turn before it is over. */
  async #probe(session: Session, slot: StageSlot, rate: number, signal: AbortSignal, waitMs: number): Promise<void> {
    for (; ; waitMs *= 2) {
      await new Promise<void>((resolve) => unref(setTimeout(resolve, waitMs)));
      if (!this.held || this.wanted || this.#done || this.#words || signal.aborted) return;
      let text: string | undefined;
      try {
        text = (await session._transcribeTurn(slot, concatPcm(this.#chunks), rate, signal)).text;
      } catch {
        // Better to stop for nothing than to talk over a caller who cannot be understood.
      }
      if (this.held && !this.#done && !signal.aborted) session._probed(this, text);
    }
  }

  get samples(): number {
    return sum(this.#chunks);
  }

  push(pcm: Int16Array): void {
    this.#chunks.push(pcm);
    this.#queue?.push(pcm);
  }

  get audio(): readonly Int16Array[] {
    return this.#chunks;
  }

  /** Only the first `samples` are the caller's. */
  keep(samples: number): void {
    const all = concatPcm(this.#chunks);
    this.#kept = true;
    this.#chunks = [all.slice(0, samples)];
  }

  /** None of it is the caller's. */
  drop(): void {
    this.other = true;
    this.cancel();
  }

  end(): void {
    this.#done = true;
    this.#queue?.end();
    this.#resolveEnd();
  }

  cancel(): void {
    this.#controller.abort();
    this.end();
  }
}

interface Heard {
  pcm: Int16Array;
  /** The same moment as it came in, with everybody in it. */
  raw: Int16Array;
}

/** Sound without a pause, in which different people may talk. */
class Stretch {
  readonly watch: SpeakerWatch;
  /** The caller's turn, while they are the one talking. */
  turn: CallerTurn | undefined;
  /** Where that turn began in the stretch, in samples. */
  turnAt = 0;
  readonly #keep: number;
  #recent: Int16Array[] = [];
  #length = 0;

  constructor(rate: number, turn: CallerTurn, judge: Judge, known: () => boolean, onVoice: (who: "caller" | "other", at: number) => void, rules: MainSpeaker["rules"]) {
    this.turn = turn;
    this.watch = new SpeakerWatch(rate, judge, known, onVoice, rules);
    this.#keep = msToSamples(6000, rate);
  }

  push({ pcm, raw }: Heard): void {
    this.#recent = keepLast([...this.#recent, pcm], this.#keep);
    this.#length += pcm.length;
    this.watch.push(raw, pcm);
  }

  /** The audio from `at` on. */
  since(at: number): Int16Array[] {
    const audio = concatPcm(this.#recent);
    return [audio.slice(Math.max(0, audio.length - (this.#length - at)))];
  }
}

// ------------------------------------------------------------------ public helpers

export async function createSession(input: SessionInput, options: SessionOptions = {}): Promise<Session> {
  if (isAuto(input)) {
    if (options.voice !== undefined) {
      throw new VoiceError("unsupported", { message: "auto() may pick any provider, and each has its own voices. Set the voice on a provider: auto({ providers: [cartesia({ voice })] })" });
    }
    input = input.pipeline(options);
  }
  if (options.key !== undefined) {
    const names = providerNames(input);
    for (const session of registry.values()) {
      if (session.key === options.key && !session.closed && sameProviders(session, names)) return session;
    }
  }
  return Session.create(input, options);
}

export async function getSession(provider: Provider, id: string): Promise<Session> {
  const session = registry.get(id);
  if (!session || session.closed || !sameProviders(session, [provider.name])) {
    throw new VoiceError("closed", { provider: provider.name, message: `No live session with id ${id}` });
  }
  return session;
}

export async function listSessions(provider: Provider): Promise<{ id: string; key: string | undefined; startedAt: Date; state: SessionState }[]> {
  return [...registry.values()]
    .filter((s) => sameProviders(s, [provider.name]))
    .map((s) => ({ id: s.id, key: s.key, startedAt: s.startedAt, state: s.state }));
}

export async function listVoices(provider: Provider, options: { signal?: AbortSignal } = {}) {
  if (!provider.listVoices) {
    throw new VoiceError("unsupported", { provider: provider.name, message: "This provider cannot list voices" });
  }
  return provider.listVoices({ signal: options.signal ?? new AbortController().signal });
}

// ------------------------------------------------------------------ internals

function isAuto(input: SessionInput): input is AutoInput {
  return typeof input === "object" && input !== null && typeof (input as AutoInput).pipeline === "function";
}

function isProvider(value: unknown): value is Provider {
  return typeof value === "object" && value !== null && typeof (value as Provider).name === "string" && "capabilities" in value;
}

function toPipeline(input: Provider | Pipeline): Pipeline {
  if (isProvider(input)) {
    return {
      stt: input.transcribe || input.listen ? input : undefined,
      tts: input.speak ? input : undefined,
      vad: input.vad ? input : undefined,
    };
  }
  if (typeof input !== "object" || input === null) {
    throw new VoiceError("unsupported", { message: "createSession needs a provider or a { stt, tts, vad } pipeline" });
  }
  const unknown = Object.keys(input).filter((k) => k !== "stt" && k !== "tts" && k !== "vad");
  if (unknown.length) throw new VoiceError("unsupported", { message: `Unknown pipeline stage: ${unknown.join(", ")}` });
  return input;
}

function providerNames(input: Provider | Pipeline): string[] {
  if (isProvider(input)) return [input.name];
  const names = new Set<string>();
  for (const value of Object.values(input) as StageInput[]) {
    for (const p of Array.isArray(value) ? value : [value]) names.add((p as Provider).name);
  }
  return [...names];
}

function sameProviders(session: Session, names: string[]): boolean {
  const parts = session.provider.split("+");
  return names.some((n) => parts.includes(n));
}

function validateOptions(options: SessionOptions, stages: Partial<Record<StageName, StageSlot>>): void {
  const unknown = Object.keys(options).filter((k) => !OPTION_KEYS.has(k));
  if (unknown.length) throw new VoiceError("unsupported", { message: `Unknown session option: ${unknown.join(", ")}` });
  if (options.sampleRate !== undefined && !SAMPLE_RATES.includes(options.sampleRate)) {
    throw new VoiceError("unsupported", { message: `sampleRate must be one of ${SAMPLE_RATES.join(", ")}` });
  }
  if (options.encoding !== undefined && options.encoding !== "pcm16" && options.encoding !== "mulaw") {
    throw new VoiceError("unsupported", { message: `The SDK cannot decode "${options.encoding}" audio yet. Use "pcm16" or "mulaw".` });
  }
  for (const key of ["timeoutMs", "idleTimeoutMs"] as const) {
    const value = options[key];
    if (value !== undefined && !(typeof value === "number" && value > 0)) {
      throw new VoiceError("unsupported", { message: `${key} must be a positive number` });
    }
  }
  if (options.interruptions !== undefined && typeof options.interruptions !== "boolean" && options.interruptions !== "immediate") {
    throw new VoiceError("unsupported", { message: 'interruptions must be true, false or "immediate"' });
  }
  if (options.vad === false && (options.mainSpeaker || options.endOfTurn)) {
    throw new VoiceError("unsupported", { message: "mainSpeaker and endOfTurn need the session's own turn detection. Remove vad: false" });
  }
  if (options.mainSpeaker) {
    const { model, threshold, isolator, strictness } = options.mainSpeaker;
    if (typeof model?.embed !== "function") throw new VoiceError("unsupported", { message: "mainSpeaker needs a model, such as { model: device.voiceprint() }" });
    if (threshold !== undefined && !(threshold > 0 && threshold < 1)) throw new VoiceError("unsupported", { message: "mainSpeaker.threshold must be between 0 and 1" });
    if (strictness !== undefined && !Object.hasOwn(RULES, strictness)) throw new VoiceError("unsupported", { message: 'mainSpeaker.strictness must be "relaxed", "balanced" or "strict"' });
    if (isolator && typeof isolator.open !== "function") throw new VoiceError("unsupported", { message: "mainSpeaker.isolator needs a model, such as device.isolator()" });
  }
  if (options.endOfTurn && typeof options.endOfTurn.finished !== "function") {
    throw new VoiceError("unsupported", { message: "endOfTurn needs a model, such as device.smartTurn()" });
  }
  if (options.vad) {
    const allowed = new Set(["silenceMs", "minSpeechMs", "threshold", "unfinishedMs"]);
    const extra = Object.keys(options.vad).filter((k) => !allowed.has(k));
    if (extra.length) throw new VoiceError("unsupported", { message: `Unknown vad option: ${extra.join(", ")}` });
  }
  if (options.voice !== undefined) {
    const tts = stages.tts;
    if (!tts) throw new VoiceError("unsupported", { message: "voice needs a text-to-speech provider" });
    const without = tts.candidates.filter((p) => !p.capabilities.voices);
    if (without.length) {
      throw new VoiceError("unsupported", { provider: without[0].name, message: "This provider does not let you choose a voice" });
    }
  }
  const languages = typeof options.language === "string" ? [options.language] : options.language;
  if (languages) {
    if (!Array.isArray(languages) || !languages.length || languages.some((one) => typeof one !== "string" || !one)) {
      throw new VoiceError("unsupported", { message: 'language needs a code such as "en", or a list such as ["en", "hi"]' });
    }
    if (new Set(languages.map(languageCode)).size < languages.length) {
      throw new VoiceError("unsupported", { message: `language lists the same language twice: ${languages.join(", ")}` });
    }
    for (const slot of [stages.stt, stages.tts]) {
      for (const p of slot?.candidates ?? []) {
        for (const language of languages) {
          if (p.languages && !p.languages.some((l) => languageMatches(l, language))) {
            throw new VoiceError("unsupported", { provider: p.name, message: `Language "${language}" is not supported` });
          }
        }
      }
    }
  }
}

function languageMatches(supported: string, wanted: string): boolean {
  const a = supported.toLowerCase();
  const b = wanted.toLowerCase();
  return a === b || a === "*" || b.startsWith(`${a}-`) || a.startsWith(`${b}-`);
}

function pickRate(supported: readonly number[] | undefined, wanted: number): number {
  if (!supported?.length) return wanted;
  if (supported.includes(wanted)) return wanted;
  return supported.find((r) => r >= wanted) ?? supported[0];
}

async function* segmentText(source: string | AsyncIterable<string>, signal: AbortSignal): AsyncGenerator<string> {
  const chunker = new SentenceChunker();
  if (typeof source === "string") {
    for (const piece of chunker.push(source)) yield piece;
  } else {
    for await (const delta of source) {
      if (signal.aborted) return;
      if (typeof delta !== "string") continue;
      for (const piece of chunker.push(delta)) yield piece;
    }
  }
  const rest = chunker.flush();
  if (rest) yield rest;
}

/** Typical speaking time per character, for sentences whose audio has not fully arrived. */
const MS_PER_CHARACTER = 60;

function heardText(segments: ActiveSpeech["segments"], played: number, sampleRate: number): string {
  const parts: string[] = [];
  for (const segment of segments) {
    if (!segment) continue;
    // Measuring against only the audio received so far would claim words the caller never heard.
    const received = segment.end - segment.start;
    const length = segment.done ? received : Math.max(received, msToSamples(segment.text.length * MS_PER_CHARACTER, sampleRate));
    const heard = Math.min(played, segment.end) - segment.start;
    if (heard > 0) parts.push(heardPrefix(segment.text, heard / length));
    if (played < segment.end) break;
  }
  return parts.filter(Boolean).join(" ");
}

function sumHeard(speech: ActiveSpeech, transport: Transport): number {
  const first = speech.segments.find(Boolean);
  return first ? Math.max(0, transport.played() - first.start) : 0;
}

function shiftEvent(event: TranscriptEvent, ms: number): TranscriptEvent {
  const shift = <T extends { startMs: number; endMs: number }>(timed: T): T => ({ ...timed, startMs: timed.startMs + ms, endMs: timed.endMs + ms });
  return { ...shift(event), ...(event.words ? { words: event.words.map(shift) } : {}) };
}

function sum(chunks: Int16Array[]): number {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  return total;
}

function keepLast(chunks: Int16Array[], samples: number): Int16Array[] {
  let total = sum(chunks);
  while (chunks.length > 1 && total - chunks[0].length >= samples) total -= chunks.shift()!.length;
  return chunks;
}

function unref(timer: unknown): void {
  (timer as { unref?: () => void }).unref?.();
}
