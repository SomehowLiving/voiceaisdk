import type { Encoding } from "./audio/input.ts";
import type { VoiceError } from "./errors.ts";

export type { Encoding };

/** Where a stage runs. */
export type Placement = "device" | "server" | "cloud";

/** The parts of a voice pipeline that can each run in a different place. */
export type StageName = "vad" | "stt" | "tts";

export interface Capabilities {
  streamingStt: boolean;
  streamingTts: boolean;
  speechToSpeech: boolean;
  wordTimings: boolean;
  diarization: boolean;
  interruptions: boolean;
  voices: boolean;
}

export interface Word {
  text: string;
  startMs: number;
  endMs: number;
  /** 0 to 1, from providers that report it. */
  confidence?: number;
  speaker?: number;
}

export interface TranscriptEvent {
  type: "partial" | "final";
  text: string;
  startMs: number;
  endMs: number;
  speaker?: number;
  words?: Word[];
  /** The language of this text, from providers that report it. In a session with several languages, always set on finals. */
  language?: string;
}

export interface Voice {
  id: string;
  name: string;
  language: string;
  gender?: string;
}

/** Passed to every provider method. Audio is always PCM16 mono at `sampleRate`. */
export interface ProviderContext {
  signal: AbortSignal;
  sampleRate: number;
  encoding: "pcm16";
  /** The language of the session. With several, the one spoken last. */
  language?: string;
  /**
   * Every language of a session that has more than one. Speech may be in any of them, so an adapter that can
   * detect the language should do that, and report it. One that ignores this gets the last one in `language`.
   */
  languages?: readonly string[];
}

export interface SpeakContext extends ProviderContext {
  voice?: string;
  speed?: number;
}

export interface ProviderTranscript {
  text: string;
  words?: Word[];
  language?: string;
}

/** Turns a voice into numbers that are alike for the same person. See `device.voiceprint()`. */
export interface SpeakerModel {
  /** `pcm` is 16 kHz mono, at least a second of speech. */
  embed(pcm: Int16Array): Promise<Float32Array>;
  /** Gets the model ready before the caller talks. */
  preload?(): Promise<void>;
}

/** Removes everybody but the caller from the sound of a call. See `device.isolator()`. */
export interface VoiceIsolator {
  /** Starts one call. */
  open(): Promise<VoiceIsolatorStream>;
  /** Gets the model ready before the caller talks. */
  preload?(): Promise<void>;
}

export interface VoiceIsolatorStream {
  /** Takes 16 kHz mono in pieces of any size. Returns what is ready, which may lag behind a little. */
  process(pcm: Int16Array): Promise<Int16Array>;
  /** Keeps the voice in `sample`, a few seconds of the caller at 16 kHz, from now on. Without one, whoever is clearest. */
  enroll(sample: Int16Array | undefined): Promise<void>;
  close?(): void;
}

/** Judges from the sound of a turn whether the caller has finished. See `device.smartTurn()`. */
export interface EndOfTurnModel {
  /** The probability (0 to 1) that the turn is complete. `pcm` is the turn so far, 16 kHz mono, ending in a pause. */
  finished(pcm: Int16Array): Promise<number>;
  /** Gets the model ready before the caller talks. */
  preload?(): Promise<void>;
}

/** A voice activity detector. `process` returns the probability (0 to 1) that a frame holds speech. */
export interface VadModel {
  readonly sampleRate: number;
  readonly frameSize: number;
  process(frame: Float32Array): number | Promise<number>;
  reset(): void;
  close?(): void | Promise<void>;
}

/**
 * A provider implements one or more stages. Built-in factories (`deepgram()`, `device.whisper()`, `mock()`)
 * return this shape, and `defineProvider` builds one for your own engine.
 */
export interface Provider {
  readonly name: string;
  readonly placement: Placement;
  readonly capabilities: Capabilities;
  /** Supported sample rates, preferred first. The session resamples to and from these. */
  readonly sampleRates?: { input?: readonly number[]; output?: readonly number[] };
  /** Language codes the provider accepts. Leave out to accept any. */
  readonly languages?: readonly string[];
  /** Language codes `speak` has a voice for, when that is fewer than `languages`. */
  readonly speaks?: readonly string[];
  /** Resolves `true` when the provider can run here, or a reason string when it cannot. */
  available?(): Promise<true | string> | true | string;
  transcribe?(audio: Int16Array, ctx: ProviderContext): Promise<ProviderTranscript>;
  listen?(audio: AsyncIterable<Int16Array>, ctx: ProviderContext): AsyncIterable<TranscriptEvent>;
  speak?(text: string, ctx: SpeakContext): AsyncIterable<Int16Array> | Promise<Int16Array>;
  vad?(ctx: { signal: AbortSignal }): VadModel | Promise<VadModel>;
  listVoices?(ctx: { signal: AbortSignal }): Promise<Voice[]>;
  close?(): void | Promise<void>;
  /** The provider's own client, socket or model (escape hatch). */
  readonly native?: unknown;
  /** Provider-specific helpers, exposed as `session.ext[name]`. */
  readonly ext?: Record<string, unknown>;
  /**
   * How `converse` should transcribe a caller's turn: stream audio into `listen` while the caller talks,
   * or send the finished turn to `transcribe`. Defaults to `"stream"` when `listen` exists.
   */
  readonly turnMode?: "stream" | "batch" | ((ctx: { languages?: readonly string[] }) => "stream" | "batch");
  /** Scripted caller turns, used by `mock()` so `converse` can run without a transport. */
  scriptedTurns?(): AsyncIterable<string> | undefined;
}

export interface PlacementEvent {
  stage: StageName;
  provider: string;
  placement: Placement;
  reason: "initial" | "fallback";
  /** The provider the stage moved away from, for fallbacks. */
  from?: string;
  /** Why the previous provider was dropped. */
  error?: VoiceError;
  /** Candidates that were skipped because they reported themselves unavailable. */
  skipped?: { provider: string; reason: string }[];
}
