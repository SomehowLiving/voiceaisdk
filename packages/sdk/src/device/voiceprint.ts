import type { EndOfTurnModel, SpeakerModel } from "../types.ts";
import { speakerFeatures, whisperFeatures } from "./features.ts";
import { onnxModel, type OnnxModelOptions } from "./onnx.ts";

export const VOICEPRINT_MODEL_URL =
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx";
export const SMART_TURN_MODEL_URL = "https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/main/smart-turn-v3.2-cpu.onnx";

type Preload = {
  /** Downloads and loads the model now instead of during the first turn. */
  preload(): Promise<void>;
};

/**
 * Recognizes voices, in any language, for the session's `mainSpeaker` option. The WeSpeaker ResNet34-LM model
 * (26 MB, CC BY 4.0) through ONNX Runtime.
 */
export function voiceprint(options: OnnxModelOptions = {}): SpeakerModel & Preload {
  const model = onnxModel("voiceprint", { ...options, model: options.model ?? VOICEPRINT_MODEL_URL });
  return {
    async embed(pcm) {
      const { data, frames } = speakerFeatures(pcm);
      return model.run(data, [1, frames, 80]);
    },
    preload: model.preload,
  };
}

/**
 * Hears whether a pause ends the turn, for the session's `endOfTurn` option. Smart Turn v3.2 by Pipecat (9 MB,
 * BSD-2-Clause, 23 languages) through ONNX Runtime.
 */
export function smartTurn(options: OnnxModelOptions = {}): EndOfTurnModel & Preload {
  const model = onnxModel("smart-turn", { ...options, model: options.model ?? SMART_TURN_MODEL_URL });
  return {
    async finished(pcm) {
      const { data, frames } = whisperFeatures(pcm, 8);
      return (await model.run(data, [1, 80, frames]))[0];
    },
    preload: model.preload,
  };
}
