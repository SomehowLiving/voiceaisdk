import type { StageName, StagePlacement, TurnMetrics } from "voiceai-sdk";

export type Language = "en" | "hi";

/** What the server tells the page, next to the audio on the same socket. */
export type ServerMessage =
  | { type: "ready"; stages: Partial<Record<StageName, StagePlacement>>; silenceMs: number }
  | { type: "status"; text: string }
  /** Something in the cloud stopped answering, so this computer took over. */
  | { type: "switched"; stages: Partial<Record<StageName, StagePlacement>>; text: string }
  | { type: "said"; text: string; final: boolean }
  /** `first` starts a new reply. If the last one was never spoken, this one replaces it. */
  | { type: "reply"; text: string; first: boolean }
  /** The reply can be heard now. */
  | { type: "speaking" }
  | { type: "spoken"; heard: string; text: string; interrupted: boolean }
  | { type: "timing"; metrics: TurnMetrics }
  | { type: "problem"; text: string };

export interface Setup {
  /** `true`, or why it can't be used. */
  cloud: true | string;
  cloudHindi: true | string;
  local: true | string;
  /** The language model that answers, if there is one. */
  model: string | undefined;
}
