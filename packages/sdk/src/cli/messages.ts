import type { StageName } from "../types.ts";
import type { Strictness } from "../speaker.ts";
import type { StagePlacement, TurnMetrics } from "../session.ts";

/** `"both"` follows the caller from one to the other. */
export type Language = "both" | "en" | "hi";

/** What the server tells the page, next to the audio on the same socket. */
export type ServerMessage =
  | { type: "ready"; stages: Partial<Record<StageName, StagePlacement>>; silenceMs: number; onlyMe?: Strictness }
  | { type: "status"; text: string }
  /** A provider failed or stopped answering, so another one took over. */
  | { type: "switched"; stages: Partial<Record<StageName, StagePlacement>>; text: string }
  | { type: "said"; text: string; final: boolean }
  /** The conversation went over to another language. */
  | { type: "language"; name: string }
  /** Heard, and not treated as a turn. */
  | { type: "ignored"; text: string; reason: "acknowledgement" | "echo" | "speaker" }
  /** `first` starts a new reply. If the last one was never spoken, this one replaces it. */
  | { type: "reply"; text: string; first: boolean }
  /** The reply can be heard now. */
  | { type: "speaking" }
  | { type: "spoken"; heard: string; text: string; interrupted: boolean }
  | { type: "timing"; metrics: TurnMetrics }
  | { type: "problem"; text: string };

export interface Choice {
  /** The provider's name, or `"auto"`. */
  id: string;
  title: string;
  local: boolean;
  /** `true`, or why it can't be used. */
  ready: true | string;
}

export interface Setup {
  /** What can listen and speak in each language, in the order `auto()` tries it. */
  listen: Record<Language, Choice[]>;
  speak: Record<Language, Choice[]>;
  /** Whether it can listen to one person only, or why not. */
  onlyMe: true | string;
  /** The language model that answers, if there is one. */
  model: string | undefined;
}
