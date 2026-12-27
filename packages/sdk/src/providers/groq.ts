import { resample } from "../audio/resample.ts";
import { decodeWav } from "../audio/wav.ts";
import { readAllBytes } from "../audio/input.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider } from "../types.ts";
import { languageNamed } from "../util/languages.ts";
import { baseLanguage, cloudClient, type CloudOptions } from "./cloud.ts";

export interface GroqOptions extends CloudOptions {
  /** Speech-to-text model. Default `"whisper-large-v3-turbo"`. */
  model?: string;
  /** Text-to-speech model. By default the language picks the English or the Arabic one. */
  voiceModel?: string;
  /** Voice, such as `"troy"`. By default the language picks one. */
  voice?: string;
  /** Words that help with names and unusual spellings. */
  prompt?: string;
  /** Default `https://api.groq.com`. */
  baseUrl?: string;
}

const NAME = "groq";
const VOICES: Record<string, { model: string; voice: string }> = {
  en: { model: "canopylabs/orpheus-v1-english", voice: "hannah" },
  ar: { model: "canopylabs/orpheus-arabic-saudi", voice: "noura" },
};
/** Groq speaks at most 200 characters per request. */
const MAX_CHARACTERS = 200;

/**
 * Groq speech-to-text (Whisper) and text-to-speech (Orpheus, English and Arabic). It transcribes finished clips
 * only, so `listen` splits the stream at pauses.
 */
export function groq(options: GroqOptions = {}): Provider {
  const base = (options.baseUrl ?? "https://api.groq.com").replace(/\/$/, "");
  const client = cloudClient(NAME, "GROQ_API_KEY", options, (key) => ({ Authorization: `Bearer ${key}` }));

  return createProvider({
    name: NAME,
    capabilities: { wordTimings: true, voices: true },
    sampleRates: { input: [16000], output: [24000] },
    speaks: Object.keys(VOICES),
    available: client.available,

    async transcribe(audio, ctx) {
      const hear = async (language: string | undefined) => {
        const form = new FormData();
        form.set("model", options.model ?? "whisper-large-v3-turbo");
        form.set("response_format", "verbose_json");
        form.append("timestamp_granularities[]", "word");
        if (language) form.set("language", baseLanguage(language));
        if (options.prompt) form.set("prompt", options.prompt);
        return client.transcribe<GroqTranscript>(`${base}/openai/v1/audio/transcriptions`, audio, ctx, form);
      };
      let json = await hear(ctx.languages ? undefined : ctx.language);
      // Groq answers with the name of the language ("English"), not its code.
      let language = ctx.languages ? languageNamed(ctx.languages, json.language) : ctx.language;
      if (ctx.languages && !language && json.text?.trim()) {
        // Whisper took it for a language that nobody speaks here, such as Urdu instead of Hindi.
        json = await hear(ctx.language);
        language = ctx.language;
      }
      return {
        text: json.text?.trim() ?? "",
        words: (json.words ?? []).map((word) => ({ text: word.word.trim(), startMs: Math.round(word.start * 1000), endMs: Math.round(word.end * 1000) })),
        language,
      };
    },

    async *speak(text, ctx) {
      if (ctx.speed !== undefined && ctx.speed !== 1) throw client.unsupported("Groq cannot change the speed of its voices");
      const preset = VOICES[ctx.language ? baseLanguage(ctx.language) : "en"];
      const model = options.voiceModel ?? preset?.model;
      const voice = ctx.voice ?? options.voice ?? preset?.voice;
      if (!model || !voice) throw client.unsupported(`Groq has no voice for "${ctx.language}"`);
      for (const input of splitText(text, MAX_CHARACTERS)) {
        const wav = await readAllBytes(client.post(`${base}/openai/v1/audio/speech`, { model, voice, input, response_format: "wav" }, ctx.signal));
        const { pcm, sampleRate } = decodeWav(wav);
        yield resample(pcm, sampleRate, ctx.sampleRate);
      }
    },
  });
}

/** Splits text into parts of at most `max` characters, after a sentence if possible, otherwise between words. */
export function splitText(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    const sentence = Math.max(...[".", "!", "?", "؟", ";", ","].map((mark) => window.lastIndexOf(`${mark} `) + 1));
    const space = window.lastIndexOf(" ");
    const at = sentence > max / 3 ? sentence : space > 0 ? space : max;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

interface GroqTranscript {
  text?: string;
  /** The English name of the language. */
  language?: string;
  words?: { word: string; start: number; end: number }[];
}
