import { Framer, levelDb, pcmToFloat } from "./audio/pcm.ts";
import type { VadModel } from "./types.ts";

export interface EnergyVadOptions {
  /** Frames this far above the tracked noise floor count as speech. Default 12 dB. */
  marginDb?: number;
  /** Frames quieter than this never count as speech. Default -48 dBFS. */
  minDb?: number;
}

/**
 * A level-based detector. The noise floor is the quietest frame of the last 1.5 seconds, so steady
 * background noise stops counting as speech once that window has seen it. It needs no model and runs
 * anywhere, but it cannot tell speech from other loud sounds. Use `device.silero()` when that matters.
 */
export function energyVad(options: EnergyVadOptions = {}): VadModel {
  const margin = options.marginDb ?? 12;
  const minDb = options.minDb ?? -48;
  const window = new Float32Array(75);
  let cursor = 0;
  const reset = () => {
    window.fill(-50);
    cursor = 0;
  };
  reset();
  return {
    sampleRate: 16000,
    frameSize: 320,
    process(frame) {
      const db = Math.max(levelDb(frame), -120);
      window[cursor] = db;
      cursor = (cursor + 1) % window.length;
      let floor = Infinity;
      for (let i = 0; i < window.length; i++) if (window[i] < floor) floor = window[i];
      const threshold = Math.max(minDb, floor + margin);
      return db >= threshold ? 1 : db >= threshold - 3 ? 0.4 : 0;
    },
    reset,
  };
}

export interface SegmenterOptions {
  /** Probability at or above which a frame counts as speech. Default 0.5. */
  threshold?: number;
  /** Probability below which a frame counts as silence while speaking. Default threshold - 0.15. */
  negThreshold?: number;
  /** Speech must last this long before a turn starts. Default 200 ms. */
  minSpeechMs?: number;
  /** Silence this long ends the turn. Default 700 ms. */
  silenceMs?: number;
}

export type SegmentEvent =
  | { type: "start"; atSample: number }
  | { type: "end"; atSample: number; speechSamples: number };

/** Turns per-frame speech probabilities into start and end of speech events. */
export class SpeechSegmenter {
  readonly model: VadModel;
  readonly #framer: Framer;
  readonly #threshold: number;
  readonly #negThreshold: number;
  readonly #minSpeechFrames: number;
  readonly #silenceFrames: number;
  #speaking = false;
  #speechRun = 0;
  #silenceRun = 0;
  #sample = 0;
  #startSample = 0;

  constructor(model: VadModel, options: SegmenterOptions = {}) {
    this.model = model;
    this.#framer = new Framer(model.frameSize);
    this.#threshold = options.threshold ?? 0.5;
    this.#negThreshold = options.negThreshold ?? Math.max(0.01, this.#threshold - 0.15);
    const frameMs = (model.frameSize / model.sampleRate) * 1000;
    this.#minSpeechFrames = Math.max(1, Math.round((options.minSpeechMs ?? 200) / frameMs));
    this.#silenceFrames = Math.max(1, Math.round((options.silenceMs ?? 700) / frameMs));
  }

  get speaking(): boolean {
    return this.#speaking;
  }

  /** Feeds audio at the model's sample rate. */
  async push(pcm: Int16Array): Promise<SegmentEvent[]> {
    const events: SegmentEvent[] = [];
    for (const frame of this.#framer.push(pcm)) {
      const probability = await this.model.process(pcmToFloat(frame));
      this.#sample += frame.length;
      if (!this.#speaking) {
        if (probability >= this.#threshold) {
          this.#speechRun++;
          if (this.#speechRun >= this.#minSpeechFrames) {
            this.#speaking = true;
            this.#silenceRun = 0;
            this.#startSample = this.#sample - this.#speechRun * this.model.frameSize;
            events.push({ type: "start", atSample: this.#startSample });
          }
        } else {
          this.#speechRun = 0;
        }
      } else if (probability < this.#negThreshold) {
        this.#silenceRun++;
        if (this.#silenceRun >= this.#silenceFrames) {
          this.#speaking = false;
          this.#speechRun = 0;
          const end = this.#sample - this.#silenceRun * this.model.frameSize;
          events.push({ type: "end", atSample: end, speechSamples: end - this.#startSample });
          this.#silenceRun = 0;
        }
      } else {
        this.#silenceRun = 0;
      }
    }
    return events;
  }

  reset(): void {
    this.#framer.reset();
    this.model.reset();
    this.#speaking = false;
    this.#speechRun = this.#silenceRun = 0;
  }
}
