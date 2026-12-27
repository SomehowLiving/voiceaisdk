import { concatPcm } from "./audio/pcm.ts";
import { resample, Resampler } from "./audio/resample.ts";
import type { SpeakerModel, VoiceIsolator } from "./types.ts";

export interface MainSpeakerOptions {
  /** Recognizes voices: `device.voiceprint()`. */
  model: SpeakerModel;
  /** Removes everybody else from the sound, also while the caller talks: `device.isolator()`. Needs about a third of a CPU core per call. */
  isolator?: VoiceIsolator;
  /** A recording of the caller, 16 kHz mono PCM, a few seconds long. By default the first clear voice of the call is the caller. */
  sample?: Int16Array;
  /**
   * What to do when it is not clear who is talking. `"relaxed"` listens, so no word of the caller gets lost.
   * `"strict"` ignores, also the caller now and then. Default `"balanced"`.
   */
  strictness?: Strictness;
  /**
   * How alike a voice must be to count as the caller, from 0 to 1. Default 0.3, and 0.05 lower until a few
   * seconds of the caller have been heard. Higher ignores more people, and at some point the caller.
   */
  threshold?: number;
  /**
   * Accept one more voice once nobody known has talked for this long, as when the phone is passed on. Default
   * 30000, and never when `"strict"`. `Infinity` turns it off.
   */
  acceptAfterMs?: number;
}

export type Strictness = "relaxed" | "balanced" | "strict";

interface Rules {
  /** How much less like the caller a voice may be once an isolator has removed the others. */
  isolated: number;
  /** The least a remark that is too short for a voiceprint must sound like the caller, or undefined to always listen to it. */
  short: number | undefined;
  /** People this many dB quieter than the caller usually is are further from the microphone. */
  quieter: number;
}
export const RULES: Record<Strictness, Rules> = {
  relaxed: { isolated: 0.1, short: undefined, quieter: Infinity },
  balanced: { isolated: 0.05, short: -0.15, quieter: 9 },
  strict: { isolated: 0, short: 0, quieter: 6 },
};
/** How much less like the caller somebody seems for every dB beyond that. */
const PER_DB = 0.04;

const RATE = 16000;
const FRAME = 320;
/** A pause this long separates one remark from the next. */
const PAUSE_MS = 400;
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
/** A voice is well known after this much speech. Until then it is easier to pass, and everything that passes is learned. */
const EARLY_MS = 5000;
/** How much easier it is at first. A voiceprint of one short sentence is less like the next one. */
const EASIER = 0.05;
/** Later ones have to be this much more alike than needed. */
const LEARN = 0.05;
/** How unlike the caller a voice must be before it is learned as somebody else's. */
const STRANGER = -0.12;
/** Somebody else is only compared with after this much of their speech. */
const FAMILIAR_MS = 2000;
const MAX_OTHERS = 4;
/** Somebody who talks over the caller makes them sound less like themselves, which must not lose them their turn. */
const OVERLAP = 0.05;
/** An isolator learns the caller from this much of their speech, and again whenever there is this much more. */
const CLIP_MS = 1500;
const CLIP_MAX_MS = 10_000;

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
  readonly rules: Rules;
  /** How loud the caller usually is, in dB. */
  #level: number | undefined;
  /** The first caller is never forgotten, whoever talks later. */
  readonly #voices: KnownVoice[] = [];
  #sample: Int16Array | undefined;
  /** Other people heard in this call. Knowing them too makes it easier to tell the caller apart. */
  readonly #others: KnownVoice[] = [];
  #stranger: Float32Array | undefined;
  /** The first voice, heard while the agent was talking. It may be the agent's own. */
  #unsure: KnownVoice | undefined;
  /** Learned once the next window sounds as much like the caller. Otherwise somebody else may have started talking in it. */
  #lesson: { voice: KnownVoice; print: Float32Array; ms: number; margin: number } | undefined;
  #heardAt = 0;
  /** Speech of the caller, for an isolator. */
  #clip: Int16Array = new Int16Array(0);
  #voice: Int16Array | undefined;

  constructor(options: MainSpeakerOptions) {
    this.#model = options.model;
    this.#threshold = options.threshold ?? 0.3;
    const strictness = options.strictness ?? "balanced";
    this.rules = RULES[strictness];
    this.#acceptAfterMs = options.acceptAfterMs ?? (strictness === "strict" ? Infinity : 30_000);
    this.#sample = options.sample;
  }

  /** Whether there is a voice to compare with. */
  get known(): boolean {
    return this.#voices.length > 0 || !!this.#sample;
  }

  /**
   * Speech of the caller, the same array until there is clearly more of it. Undefined before they are known, and
   * after they have been away for so long that somebody else may be the caller now.
   */
  voice(now: number, agentAt: number): Int16Array | undefined {
    if (this.#sample) return this.#sample;
    return this.#away(now, agentAt) ? undefined : this.#voice;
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
      this.#clip = this.#voice = sample;
      this.#voices.push({ sum: unit(await this.#model.embed(sample)).map((v) => v * ms), ms });
      this.#heardAt = now;
    }
    const ms = pcm.length / (RATE / 1000);
    learn &&= ms >= MIN_MS;
    const print = unit(await this.#model.embed(pcm));
    const [best, alike] = closest(this.#voices, print);
    // Less speech is less alike, whoever says it.
    let margin = alike - this.#limit(best) + (ms < WINDOW_MS ? 0.05 : 0);
    const [, rival] = closest(this.#others.filter((voice) => voice.ms >= FAMILIAR_MS), print);
    // Once there is somebody to compare with, being closer to the caller than to them counts too.
    if (best && rival > -1) margin = 0.7 * margin + 0.3 * (alike - rival);
    const level = 20 * Math.log10(loudness(pcm) + 1);
    if (this.#level !== undefined) margin -= PER_DB * Math.max(0, this.#level - level - this.rules.quieter);
    if (best && margin >= 0) {
      this.#heardAt = now;
      this.#stranger = undefined;
      const sure = learn && margin >= (best.ms < EARLY_MS ? 0 : LEARN);
      // Goes on for the whole call, because people move.
      if (sure) this.#level = this.#level === undefined ? level : 0.8 * this.#level + 0.2 * level;
      const lesson = this.#lesson;
      if (sure && lesson && margin >= lesson.margin - 0.1) {
        this.#learn(lesson.voice, lesson.print);
        this.#keep(pcm.subarray(-STEP_MS * (RATE / 1000)));
      }
      this.#lesson = sure && best.ms < ENOUGH_MS ? { voice: best, print, ms, margin } : undefined;
      return margin;
    }
    this.#lesson = undefined;
    if (best && (!learn || !this.#away(now, agentAt) || this.#voices.length >= MAX_VOICES)) {
      if (learn && margin < STRANGER) this.#meet(print, ms);
      else this.#stranger = undefined;
      return margin;
    }
    if (learn) {
      this.#voices.push({ sum: print.map((v) => v * ms), ms });
      this.#clip = new Int16Array(0);
      this.#keep(pcm);
      this.#level = level;
      this.#heardAt = now;
    } else if (ms >= MIN_MS) {
      const [same, close] = closest(this.#unsure ? [this.#unsure] : [], print);
      if (same && close >= this.#threshold) this.#learn(same, print);
      else this.#unsure = { sum: print.map((v) => v * ms), ms };
      this.#heardAt = now;
    }
    return SURELY_CALLER;
  }

  /** Somebody talked over the agent. `caller`: their words show that it was not the agent's own voice. */
  settle(caller: boolean): void {
    if (caller && this.#unsure && !this.#voices.length) this.#voices.push(this.#unsure);
    this.#unsure = undefined;
  }

  #away(now: number, agentAt: number): boolean {
    return now - Math.max(this.#heardAt, agentAt) >= this.#acceptAfterMs;
  }

  #keep(pcm: Int16Array): void {
    if (this.#clip.length >= CLIP_MAX_MS * (RATE / 1000)) return;
    this.#clip = concatPcm([this.#clip, pcm]);
    const more = this.#clip.length - (this.#clip.length > pcm.length ? (this.#voice?.length ?? 0) : 0);
    if (more >= CLIP_MS * (RATE / 1000)) this.#voice = this.#clip;
  }

  /** Learns somebody else's voice, from the second window in a row that is nothing like the caller. */
  #meet(print: Float32Array, ms: number): void {
    const before = this.#stranger;
    this.#stranger = print;
    if (!before) return;
    const [known, alike] = closest(this.#others, print);
    if (known && (alike >= this.#threshold || this.#others.length >= MAX_OTHERS)) {
      if (known.ms < ENOUGH_MS) this.#learn(known, print);
    } else {
      this.#others.push({ sum: print.map((v) => v * ms), ms });
    }
  }

  /** Windows overlap, so each one only adds a step of new speech. */
  #learn(voice: KnownVoice, print: Float32Array): void {
    voice.sum = voice.sum.map((v, i) => v + print[i] * STEP_MS);
    voice.ms += STEP_MS;
  }

  #limit(voice: KnownVoice | undefined): number {
    const known = Math.max(0, Math.min(1, ((voice?.ms ?? 0) - WINDOW_MS) / (EARLY_MS - WINDOW_MS)));
    return this.#threshold - EASIER * (1 - known);
  }
}

/** Returns how much more alike the caller `pcm` is than it has to be. `heard`: the same sound after an isolator. */
export type Judge = (pcm: Int16Array, heard?: Int16Array) => Promise<number>;

type Frame = { at: number; pcm: Int16Array; heard?: Int16Array };

/** Follows who is talking through one stretch of sound. */
export class SpeakerWatch {
  /** Undefined until there has been enough speech to tell. */
  who: Who | undefined;
  readonly #judge: Judge;
  readonly #known: () => boolean;
  /** `at` is where in the stretch this voice began, in samples of the input. */
  readonly #onVoice: (who: Who, at: number) => void;
  readonly #resampler: Resampler;
  readonly #heard: Resampler;
  readonly #scale: number;
  readonly #rules: Rules;
  /** Frames with sound. Silence says nothing about who is talking. */
  #voiced: Frame[] = [];
  /** The last speech of anybody, with what an isolator removed. */
  readonly #around: Int16Array[] = [];
  #loudestAround = 0;
  #quietMs = 0;
  #voicedMs = 0;
  #judgedMs = 0;
  #loudest = 0;
  #rest: Int16Array = new Int16Array(0);
  #restHeard = this.#rest;
  #at = 0;
  /** The first window that sounded like somebody else than `who`. */
  #doubt: Who | undefined;
  /** The last windows: where their frames were, and how much each sounded like the caller. */
  #windows: { at: number[]; margin: number }[] = [];
  #running: Promise<void> | undefined;
  #closed = false;

  constructor(rate: number, judge: Judge, known: () => boolean, onVoice: (who: Who, at: number) => void, rules = RULES.balanced) {
    this.#rules = rules;
    this.#resampler = new Resampler(rate, RATE);
    this.#heard = new Resampler(rate, RATE);
    this.#scale = rate / RATE;
    this.#judge = judge;
    this.#known = known;
    this.#onVoice = onVoice;
  }

  /** What was going on before this stretch, for when that is all there is to judge a scrap by. */
  recall(before: Int16Array): void {
    const pcm = resample(before, this.#scale * RATE, RATE);
    for (let i = 0; i + FRAME <= pcm.length; i += FRAME) this.#hearAround(pcm.slice(i, i + FRAME));
  }

  /** `heard`: the same sound after an isolator. Only moments with sound in it are judged. */
  push(input: Int16Array, heard = input): void {
    const add = (rest: Int16Array, pcm: Int16Array) => (rest.length ? concatPcm([rest, pcm]) : pcm);
    const all = add(this.#rest, this.#resampler.process(input));
    const loud = heard === input && this.#rest === this.#restHeard ? all : add(this.#restHeard, this.#heard.process(heard));
    let i = 0;
    for (; i + FRAME <= all.length; i += FRAME) {
      const frame = all.slice(i, i + FRAME);
      const isolated = loud === all ? undefined : loud.slice(i, i + FRAME);
      if (isolated) this.#hearAround(frame);
      const level = loudness(isolated ?? frame);
      this.#loudest = Math.max(this.#loudest * 0.999, level);
      if (level > 60 && level > this.#loudest * 0.06) {
        this.#voiced.push({ at: this.#at, pcm: frame, heard: isolated });
        this.#voicedMs += FRAME_MS;
        if (this.#voiced.length > 400) this.#voiced.shift();
      }
      this.#at += FRAME;
    }
    this.#rest = all.slice(i);
    this.#restHeard = loud === all ? this.#rest : loud.slice(i);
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
    // An isolator can leave a scrap of what somebody else said. The sound it came from is long enough to judge.
    if (!this.#judgedMs && this.#around.length * FRAME_MS >= MIN_MS && this.#known()) {
      this.#judgedMs = this.#voicedMs;
      const margin = await this.#judge(concatPcm(this.#around));
      // It removed most of this, which is a sign of somebody else. So there is no benefit of the doubt here.
      if (margin < this.#rules.isolated && !this.#closed) this.#decide("other", 0);
    }
    // Too short to be sure, so it takes less to pass, unless somebody else was just talking.
    const least = afterOther ? -OVERLAP : this.#rules.short;
    const said = this.#around.length > this.#voiced.length ? this.#around : this.#voiced.map((f) => f.pcm);
    if (!this.#judgedMs && least !== undefined && said.length * FRAME_MS >= SCRAP_MS && this.#known()) {
      const margin = await this.#judge(concatPcm(said));
      if (margin < least && !this.#closed) this.#decide("other", 0);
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
    const isolated = frames.flatMap((f) => f.heard ?? []);
    const margin = await this.#judge(concatPcm(frames.map((f) => f.pcm)), isolated.length === frames.length ? concatPcm(isolated) : undefined);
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

  #hearAround(frame: Int16Array): void {
    const level = loudness(frame);
    this.#loudestAround = Math.max(this.#loudestAround * 0.999, level);
    if (level > 60 && level > this.#loudestAround * 0.06) {
      // What was said before a pause may have been somebody else.
      if (this.#quietMs >= PAUSE_MS) this.#around.length = 0;
      this.#quietMs = 0;
      this.#around.push(frame);
    } else this.#quietMs += FRAME_MS;
    if (this.#around.length > WINDOW_MS / FRAME_MS) this.#around.shift();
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

function loudness(frame: Int16Array): number {
  let energy = 0;
  for (const s of frame) energy += s * s;
  return Math.sqrt(energy / Math.max(1, frame.length));
}

/** The voice that is most like `print`, and how much. */
function closest(voices: KnownVoice[], print: Float32Array): [KnownVoice | undefined, number] {
  let best: KnownVoice | undefined;
  let alike = -1;
  for (const voice of voices) {
    const score = dot(print, unit(voice.sum));
    if (score > alike) [best, alike] = [voice, score];
  }
  return [best, alike];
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
