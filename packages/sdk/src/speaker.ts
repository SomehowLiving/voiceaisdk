import { concatPcm } from "./audio/pcm.ts";
import { Resampler } from "./audio/resample.ts";
import type { SpeakerModel } from "./types.ts";

export interface MainSpeakerOptions {
  /** Recognizes voices: `device.voiceprint()`. */
  model: SpeakerModel;
  /** A recording of the caller, 16 kHz mono PCM, a few seconds long. By default the first clear voice of the call is the caller. */
  sample?: Int16Array;
  /** How alike a voice must be to count as the caller, from 0 to 1. Default 0.25. Higher ignores more people, and at some point the caller. */
  threshold?: number;
  /** Accept one more voice once nobody known has talked for this long, as when the phone is passed on. Default 30000. */
  acceptAfterMs?: number;
}

const RATE = 16000;
const FRAME = 320;
const FRAME_MS = 20;
/** Voices cannot be told apart in less speech than this. */
const MIN_MS = 1000;
/** Except right after somebody else, when this much is enough to notice that they go on. */
const SCRAP_MS = 300;
const WINDOW_MS = 1500;
const STEP_MS = 500;
/** A voice stops being learned after this much speech. */
const ENOUGH_MS = 15_000;
const MAX_VOICES = 3;
/** A change of voice this close to a pause happened in the pause. */
const SNAP_MS = 500;
/** How far from the threshold a voice must be to believe a single window. */
const SURELY_CALLER = 0.1;
const SURELY_OTHER = -0.1;
const TYPICAL_CALLER = 0.3;
const TYPICAL_OTHER = -0.1;
/** Somebody who talks over the caller makes them sound less like themselves, which must not lose them their turn. */
const OVERLAP = 0.05;

export type Who = "caller" | "other";

export interface JudgeContext {
  /** False when this may be the agent's own voice. */
  learn: boolean;
  now: number;
  /** When the agent last talked. A caller who listens is not away. */
  agentAt: number;
}

interface KnownVoice {
  /** Voiceprints added up, weighted by how much speech they come from. */
  sum: Float32Array;
  ms: number;
}

/** What the caller sounds like, learned while they talk. */
export class MainSpeaker {
  readonly #model: SpeakerModel;
  readonly #threshold: number;
  readonly #acceptAfterMs: number;
  /** The first caller is never forgotten, whoever talks later. */
  readonly #voices: KnownVoice[] = [];
  #sample: Int16Array | undefined;
  /** Learned once the next window sounds as much like the caller. Otherwise somebody else may have started talking in it. */
  #lesson: { voice: KnownVoice; print: Float32Array; ms: number; margin: number } | undefined;
  #heardAt = 0;

  constructor(options: MainSpeakerOptions) {
    this.#model = options.model;
    this.#threshold = options.threshold ?? 0.25;
    this.#acceptAfterMs = options.acceptAfterMs ?? 30_000;
    this.#sample = options.sample;
  }

  /** Whether there is a voice to compare with. */
  get known(): boolean {
    return this.#voices.length > 0 || !!this.#sample;
  }

  preload(): Promise<void> | undefined {
    return this.#model.preload?.();
  }

  /** How much more alike the caller this is than it has to be. Negative for somebody else. */
  async judge(pcm: Int16Array, { learn, now, agentAt }: JudgeContext): Promise<number> {
    if (this.#sample) {
      const sample = this.#sample;
      this.#sample = undefined;
      const ms = sample.length / (RATE / 1000);
      this.#voices.push({ sum: unit(await this.#model.embed(sample)).map((v) => v * ms), ms });
      this.#heardAt = now;
    }
    const ms = pcm.length / (RATE / 1000);
    learn &&= ms >= MIN_MS;
    const print = unit(await this.#model.embed(pcm));
    let best: KnownVoice | undefined;
    let alike = -1;
    for (const voice of this.#voices) {
      const score = dot(print, unit(voice.sum));
      if (score > alike) [best, alike] = [voice, score];
    }
    // Less speech is less alike, whoever says it.
    const margin = alike - this.#threshold + (ms < WINDOW_MS ? 0.05 : 0);
    if (best && margin >= 0) {
      this.#heardAt = now;
      const sure = learn && margin >= SURELY_CALLER;
      const lesson = this.#lesson;
      if (sure && lesson && margin >= lesson.margin - 0.1) this.#learn(lesson.voice, lesson.print, lesson.ms);
      this.#lesson = sure && best.ms < ENOUGH_MS ? { voice: best, print, ms, margin } : undefined;
      return margin;
    }
    this.#lesson = undefined;
    const away = now - Math.max(this.#heardAt, agentAt) >= this.#acceptAfterMs;
    if (best && (!learn || !away || this.#voices.length >= MAX_VOICES)) return margin;
    if (learn) {
      this.#voices.push({ sum: print.map((v) => v * ms), ms });
      this.#heardAt = now;
    }
    return SURELY_CALLER;
  }

  #learn(voice: KnownVoice, print: Float32Array, ms: number): void {
    voice.sum = voice.sum.map((v, i) => v + print[i] * ms);
    voice.ms += ms;
  }
}

/** Follows who is talking through one stretch of sound. */
export class SpeakerWatch {
  /** Undefined until there has been enough speech to tell. */
  who: Who | undefined;
  readonly #judge: (pcm: Int16Array) => Promise<number>;
  readonly #known: () => boolean;
  /** `at` is where in the stretch this voice began, in samples of the input. */
  readonly #onVoice: (who: Who, at: number) => void;
  readonly #resampler: Resampler;
  readonly #scale: number;
  /** Frames with sound. Silence says nothing about who is talking. */
  #voiced: { at: number; pcm: Int16Array }[] = [];
  #voicedMs = 0;
  #judgedMs = 0;
  #loudest = 0;
  #rest: Int16Array = new Int16Array(0);
  #at = 0;
  /** The first window that sounded like somebody else than `who`. */
  #doubt: Who | undefined;
  /** The last windows: where their frames were, and how much each sounded like the caller. */
  #windows: { at: number[]; margin: number }[] = [];
  #running: Promise<void> | undefined;
  #closed = false;

  constructor(rate: number, judge: (pcm: Int16Array) => Promise<number>, known: () => boolean, onVoice: (who: Who, at: number) => void) {
    this.#resampler = new Resampler(rate, RATE);
    this.#scale = rate / RATE;
    this.#judge = judge;
    this.#known = known;
    this.#onVoice = onVoice;
  }

  push(input: Int16Array): void {
    const pcm = this.#resampler.process(input);
    const all = this.#rest.length ? concatPcm([this.#rest, pcm]) : pcm;
    let i = 0;
    for (; i + FRAME <= all.length; i += FRAME) {
      const frame = all.slice(i, i + FRAME);
      let energy = 0;
      for (const s of frame) energy += s * s;
      const level = Math.sqrt(energy / FRAME);
      this.#loudest = Math.max(this.#loudest * 0.999, level);
      if (level > 60 && level > this.#loudest * 0.06) {
        this.#voiced.push({ at: this.#at, pcm: frame });
        this.#voicedMs += FRAME_MS;
        if (this.#voiced.length > 400) this.#voiced.shift();
      }
      this.#at += FRAME;
    }
    this.#rest = all.slice(i);
    const due = this.#judgedMs ? this.#judgedMs + STEP_MS : this.#known() ? MIN_MS : WINDOW_MS;
    if (this.#voicedMs >= due && !this.#running && !this.#closed) this.#running = this.#run().finally(() => (this.#running = undefined));
  }

  /**
   * The stretch is over: decides with what there is. `who` stays undefined after too little speech.
   * `afterOther`: somebody else was talking right before.
   */
  async end(afterOther = false): Promise<void> {
    await this.#running;
    if (this.#closed) return;
    if (!this.#judgedMs && this.#voicedMs >= MIN_MS) await this.#run();
    if (!this.#judgedMs && afterOther && this.#voicedMs >= SCRAP_MS) {
      const margin = await this.#judge(concatPcm(this.#voiced.map((f) => f.pcm)));
      if (margin < -OVERLAP && !this.#closed) this.#decide("other", 0);
    }
    if (!this.who && this.#doubt) this.#decide(this.#doubt, 0);
    this.#closed = true;
  }

  close(): void {
    this.#closed = true;
  }

  async #run(): Promise<void> {
    this.#judgedMs = this.#voicedMs;
    const frames = this.#voiced.slice(-WINDOW_MS / FRAME_MS);
    const margin = await this.#judge(concatPcm(frames.map((f) => f.pcm)));
    if (this.#closed) return;
    this.#windows.push({ at: frames.map((f) => f.at), margin });
    if (this.#windows.length > 5) this.#windows.shift();
    const who = margin >= (this.who === "caller" ? -OVERLAP : 0) ? "caller" : "other";
    if (who === this.who) {
      this.#doubt = undefined;
      return;
    }
    // One window can be wrong. A first impression is only believed when it is the caller, because losing them is worse.
    const sure = this.who ? margin >= SURELY_CALLER || margin < SURELY_OTHER : who === "caller";
    if (sure || this.#doubt === who) this.#decide(who, this.who ? this.#change() : 0);
    else this.#doubt = who;
  }

  #decide(who: Who, at: number): void {
    this.who = who;
    this.#doubt = undefined;
    this.#windows = this.#windows.slice(-1);
    this.#onVoice(who, Math.round(at * this.#scale));
  }

  /**
   * Where the voice changed. The more of a window belongs to the new voice, the further its margin has moved
   * from the old voice's to the new one's. The nearest pause is most likely the exact place.
   */
  #change(): number {
    const margins = this.#windows.map((w) => w.margin);
    // The last window may still hold some of the old voice, so the new one is assumed to be at least typical.
    const last = this.who === "caller" ? Math.min(...margins, TYPICAL_OTHER) : Math.max(...margins, TYPICAL_CALLER);
    const first = this.who === "caller" ? Math.max(...margins) : Math.min(...margins);
    let guess = { at: this.#windows[0].at[0], share: Infinity };
    for (const { at, margin } of this.#windows) {
      const share = Math.max(0, Math.min(1, (margin - first) / (last - first)));
      // A window that is about half and half tells the most.
      if (Math.abs(share - 0.5) <= Math.abs(guess.share - 0.5)) guess = { at: at[Math.round((1 - share) * (at.length - 1))], share };
    }
    let best = guess.at;
    let longest = 60 * (RATE / 1000);
    let end: number | undefined;
    for (const { at } of this.#voiced) {
      if (end !== undefined && at - end > longest && at >= guess.at - SNAP_MS * (RATE / 1000) && end <= guess.at + SNAP_MS * (RATE / 1000)) {
        longest = at - end;
        best = end + longest / 2;
      }
      end = at + FRAME;
    }
    return best;
  }
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function unit(v: Float32Array): Float32Array {
  const length = Math.sqrt(dot(v, v)) || 1;
  return v.map((x) => x / length);
}
