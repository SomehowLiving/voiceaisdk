import { createProvider } from "../provider/index.ts";
import type { Provider } from "../types.ts";
import { energyVad, type EnergyVadOptions } from "../vad.ts";
import { kokoro } from "./kokoro.ts";
import { probe } from "./runtime.ts";
import { silero } from "./silero.ts";
import { moonshine, whisper } from "./transformers.ts";
import { isolator } from "./isolator.ts";
import { smartTurn, voiceprint } from "./voiceprint.ts";

/** The level-based detector as a provider, for use as the last entry in a `vad` fallback list. */
function energy(options: EnergyVadOptions = {}): Provider {
  return createProvider({ name: "energy", placement: "device", vad: () => energyVad(options) });
}

/**
 * Stages that run on the user's device (browser, React Native) or in your own process (Node, Bun).
 * Put them first in a fallback list and a cloud provider after them:
 *
 * ```ts
 * await createSession({
 *   vad: device.silero(),
 *   stt: [device.moonshine(), deepgram()],
 *   tts: [device.kokoro(), deepgram()],
 * });
 * ```
 */
export const device = { silero, whisper, moonshine, kokoro, energy, voiceprint, smartTurn, isolator, probe };

export { energy, isolator, kokoro, moonshine, probe, silero, smartTurn, voiceprint, whisper };
export { ISOLATOR_MODEL_URL } from "./isolator.ts";
export { SMART_TURN_MODEL_URL, VOICEPRINT_MODEL_URL } from "./voiceprint.ts";
export type { OnnxModelOptions } from "./onnx.ts";
export { SILERO_MODEL_URL, type OrtModule, type OrtSession, type OrtTensor, type SileroOptions } from "./silero.ts";
export type { AsrPipeline, SpeechModelOptions, TransformersModule } from "./transformers.ts";
export type { KokoroEngine, KokoroModule, KokoroOptions } from "./kokoro.ts";
export type { DeviceReport, ModelProvider, Runtime } from "./runtime.ts";
