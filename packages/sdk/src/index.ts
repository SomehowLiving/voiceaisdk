// `await using` needs Symbol.asyncDispose. Runtimes older than Node 24 lack it.
(Symbol as { asyncDispose?: symbol }).asyncDispose ??= Symbol.for("Symbol.asyncDispose");

export { agent, type Agent, type AgentMessage, type AgentModel, type AgentOptions, type AgentTool, type ModelRequest } from "./agent.ts";
export { auto, type AutoInput, type AutoOptions } from "./auto.ts";
export { chatModel, type ChatModelOptions } from "./model.ts";
export {
  createSession,
  getSession,
  listSessions,
  listVoices,
  Session,
  type CloseReason,
  type HistoryItem,
  type Pipeline,
  type SessionEvents,
  type SessionInput,
  type SessionOptions,
  type SessionState,
  type SpeakOptions,
  type StagePlacement,
  type TranscribeOptions,
  type TranscribeResult,
  type TurnContext,
  type TurnHandler,
  type TurnMetrics,
  type TurnReply,
  type VadOptions,
} from "./session.ts";
export type { MainSpeakerOptions, Strictness } from "./speaker.ts";
export { Speech, type SpeakResult, type SpeechChunk, type SpeechFormat } from "./speech.ts";
export { VoiceError, type VoiceErrorCode } from "./errors.ts";
export { memoryTransport, PlaybackClock, type MemoryCaller, type MemoryTransportOptions, type Transport } from "./transport.ts";
export { energyVad, SpeechSegmenter, type EnergyVadOptions, type SegmenterOptions } from "./vad.ts";
export type { StageInput } from "./placement.ts";
export type {
  Capabilities,
  Encoding,
  EndOfTurnModel,
  VoiceIsolator,
  VoiceIsolatorStream,
  Placement,
  PlacementEvent,
  Provider,
  SpeakerModel,
  StageName,
  TranscriptEvent,
  VadModel,
  Voice,
  Word,
} from "./types.ts";
export type { AudioInput, AudioStream } from "./audio/input.ts";
