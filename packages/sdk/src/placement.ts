import { isAbortError, toVoiceError, VoiceError } from "./errors.ts";
import type { PlacementEvent, Provider, StageName } from "./types.ts";

export type StageInput = Provider | readonly Provider[];

const IMPLEMENTS: Record<StageName, (p: Provider) => boolean> = {
  vad: (p) => typeof p.vad === "function",
  stt: (p) => typeof p.transcribe === "function" || typeof p.listen === "function",
  tts: (p) => typeof p.speak === "function",
};

export function implementsStage(provider: Provider, stage: StageName): boolean {
  return IMPLEMENTS[stage](provider);
}

/** Errors that mean "try the next provider" rather than "the caller made a mistake". */
function shouldFallBack(error: VoiceError): boolean {
  return error.code !== "closed" && error.code !== "invalid_audio";
}

/**
 * One stage of the pipeline and its ordered list of candidate providers. The first available candidate
 * runs; when it fails, the stage moves to the next one and reports a `placement` event.
 */
export class StageSlot {
  readonly stage: StageName;
  readonly candidates: readonly Provider[];
  #index = -1;
  readonly #emit: (event: PlacementEvent) => void;

  constructor(stage: StageName, input: StageInput, emit: (event: PlacementEvent) => void) {
    this.stage = stage;
    const list = Array.isArray(input) ? [...input] : [input as Provider];
    for (const candidate of list) {
      if (!implementsStage(candidate, stage)) {
        throw new VoiceError("unsupported", {
          provider: candidate.name,
          message: `This provider cannot be used for the ${stage} stage`,
        });
      }
    }
    if (!list.length) throw new VoiceError("unsupported", { message: `The ${stage} stage has no providers` });
    this.candidates = list;
    this.#emit = emit;
  }

  get current(): Provider {
    if (this.#index < 0) throw new VoiceError("closed", { message: `The ${this.stage} stage is not ready` });
    return this.candidates[this.#index];
  }

  get ready(): boolean {
    return this.#index >= 0;
  }

  /** Picks the first candidate that reports itself available. */
  async init(): Promise<void> {
    const skipped: { provider: string; reason: string }[] = [];
    const next = await this.#findFrom(0, skipped);
    if (next < 0) {
      throw new VoiceError("unsupported", {
        message: `No provider for the ${this.stage} stage can run here: ${skipped.map((s) => `${s.provider} (${s.reason})`).join(", ")}`,
      });
    }
    this.#index = next;
    const provider = this.candidates[next];
    this.#emit({
      stage: this.stage,
      provider: provider.name,
      placement: provider.placement,
      reason: "initial",
      ...(skipped.length ? { skipped } : {}),
    });
  }

  /**
   * Moves past `failed` after an error. Returns the new provider, or undefined when none is left.
   * A no-op when another call already moved past `failed`.
   */
  async fallBack(failed: Provider, error: VoiceError): Promise<Provider | undefined> {
    if (this.current !== failed) return this.current;
    const skipped: { provider: string; reason: string }[] = [];
    const next = await this.#findFrom(this.#index + 1, skipped);
    if (next < 0) return undefined;
    if (this.current !== failed) return this.current;
    this.#index = next;
    const provider = this.candidates[next];
    this.#emit({
      stage: this.stage,
      provider: provider.name,
      placement: provider.placement,
      reason: "fallback",
      from: failed.name,
      error,
      ...(skipped.length ? { skipped } : {}),
    });
    return provider;
  }

  /** Runs `fn` on the current provider, falling back through the candidates on failure. */
  async run<T>(fn: (provider: Provider) => Promise<T>, signal?: AbortSignal): Promise<T> {
    let provider = this.current;
    let firstError: VoiceError | undefined;
    for (;;) {
      try {
        return await fn(provider);
      } catch (thrown) {
        if (signal?.aborted || isAbortError(thrown)) throw thrown;
        const error = toVoiceError(thrown, provider.name) as VoiceError;
        if (!shouldFallBack(error)) throw error;
        firstError ??= error;
        const next = await this.fallBack(provider, error);
        if (!next || next === provider) throw firstError;
        provider = next;
      }
    }
  }

  async #findFrom(start: number, skipped: { provider: string; reason: string }[]): Promise<number> {
    for (let i = start; i < this.candidates.length; i++) {
      const candidate = this.candidates[i];
      let verdict: true | string;
      try {
        verdict = candidate.available ? await candidate.available() : true;
      } catch (error) {
        verdict = error instanceof Error ? error.message : String(error);
      }
      if (verdict === true) return i;
      skipped.push({ provider: candidate.name, reason: verdict });
    }
    return -1;
  }
}
