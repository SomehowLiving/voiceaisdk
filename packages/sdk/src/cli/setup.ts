import { existsSync } from "node:fs";
import { auto, type AutoInput } from "../auto.ts";
import { device } from "../device/index.ts";
import { modelAvailable } from "../device/runtime.ts";
import { CLOUD } from "../providers/all.ts";
import type { MainSpeakerOptions } from "../speaker.ts";
import type { Provider } from "../types.ts";
import type { Choice, Language, Setup } from "./messages.ts";

/** How long a cloud service may stay silent before something else takes over. */
export const PATIENCE_MS = 4000;

const TITLES = new Map([...CLOUD.map(({ title }) => [title.toLowerCase(), title] as const), ["moonshine", "Moonshine"], ["whisper", "Whisper"], ["kokoro", "Kokoro"], ["silero", "Silero"]]);
export const titleOf = (name: string): string => TITLES.get(name) ?? name;

/** Reads the keys of the project the command runs in. What is already set in the environment wins. */
export function loadKeys(): void {
  for (const file of [".env.local", ".env"]) {
    if (existsSync(file)) process.loadEnvFile?.(file);
  }
}

/** The language model for the talk page: `TALK_MODEL`, or the first service with a key and a model we have tried. */
export function answerModel(): string | undefined {
  return process.env.TALK_MODEL ?? (process.env.GROQ_API_KEY ? "groq/openai/gpt-oss-20b" : undefined);
}

export function providers(): AutoInput {
  const cacheDir = process.env.VOICE_MODELS_DIR;
  const silero = `${cacheDir}/silero/silero_vad_v5.onnx`;
  return auto({ timeoutMs: PATIENCE_MS, ...(cacheDir ? { cacheDir } : {}), ...(cacheDir && existsSync(silero) ? { providers: [device.silero({ model: silero })] } : {}) });
}

/** What it takes to listen to one person only. */
export function mainSpeaker(): MainSpeakerOptions {
  const cacheDir = process.env.VOICE_MODELS_DIR;
  return { model: device.voiceprint({ cacheDir }), isolator: device.isolator({ cacheDir }) };
}

export async function ready(provider: Provider): Promise<true | string> {
  try {
    return (await provider.available?.()) ?? true;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** The `language` option for each choice on the page. */
export const SPOKEN: Record<Language, string[]> = { both: ["hi", "en"], en: ["en"], hi: ["hi"] };

export async function describe(input: AutoInput): Promise<Setup> {
  const choices = (list: Provider[]) =>
    Promise.all(list.map(async (provider): Promise<Choice> => ({ id: provider.name, title: titleOf(provider.name), local: provider.placement !== "cloud", ready: await ready(provider) })));
  const each = async (stage: "stt" | "tts"): Promise<Record<Language, Choice[]>> => ({
    both: await choices(input.pipeline({ language: SPOKEN.both })[stage]),
    en: await choices(input.pipeline({ language: SPOKEN.en })[stage]),
    hi: await choices(input.pipeline({ language: SPOKEN.hi })[stage]),
  });
  return { listen: await each("stt"), speak: await each("tts"), model: answerModel(), onlyMe: modelAvailable(true, "onnxruntime-node") };
}
