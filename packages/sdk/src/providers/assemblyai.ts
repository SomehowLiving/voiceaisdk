import { VoiceError } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider, Word } from "../types.ts";
import { baseLanguage, cloudClient, type CloudOptions } from "./cloud.ts";

export interface AssemblyAIOptions extends CloudOptions {
  /** Speech-to-text model for finished clips. Default `"universal-3-6-pro"`. */
  model?: string;
  /** Speech-to-text model for `listen`. Default `"assemblyai-stt-3-7-realtime-agent"`. */
  liveModel?: string;
  /** Voice ID, such as `"aai-selena"`. By default AssemblyAI picks one for the language. */
  voice?: string;
  /** Up to 100 names or terms to listen for. */
  keyterms?: string[];
  /** Silence in ms after which an utterance always ends in `listen`. AssemblyAI ends finished sentences sooner. Default 1280. */
  endpointingMs?: number;
  /**
   * Follow the main speaker in `listen`, and leave out other voices and noise. `"near-field"` suits headsets
   * and phones, `"far-field"` laptops and rooms. Off by default.
   */
  voiceFocus?: "near-field" | "far-field";
  /** How hard `voiceFocus` suppresses everything else, from 0 to 1. Default 0.5, which lets clear voices through. */
  voiceFocusThreshold?: number;
  /** Where your audio is processed. Default `"us"` for speech, and the nearest region for transcription. */
  region?: "us" | "eu";
}

const NAME = "assemblyai";
/** The languages AssemblyAI speaks. Its speech API wants their names. */
const SPOKEN: Record<string, string> = {
  en: "english",
  es: "spanish",
  de: "german",
  it: "italian",
  pt: "portuguese",
  fr: "french",
  af: "afrikaans",
  ar: "arabic",
  yue: "cantonese",
  ca: "catalan",
  zh: "chinese",
  da: "danish",
  nl: "dutch",
  fi: "finnish",
  he: "hebrew",
  hi: "hindi",
  ja: "japanese",
  ko: "korean",
  no: "norwegian",
  ro: "romanian",
  ru: "russian",
  sv: "swedish",
  tr: "turkish",
  ur: "urdu",
  vi: "vietnamese",
};
/** It also understands these, but cannot speak them. */
const LISTEN_ONLY = ["et", "gl", "mr", "nn", "fa", "xh", "zu"];

/** AssemblyAI speech-to-text (clips and live) in 32 languages and text-to-speech in 25. */
export function assemblyai(options: AssemblyAIOptions = {}): Provider {
  const client = cloudClient(NAME, "ASSEMBLYAI_API_KEY", options, (key) => ({ Authorization: key }));
  const zone = options.region ? `.${options.region}` : "";

  return createProvider({
    name: NAME,
    capabilities: { streamingStt: true, streamingTts: true, wordTimings: true, voices: true },
    sampleRates: { input: [16000, 24000, 8000, 48000], output: [24000, 16000, 8000, 22050] },
    languages: [...Object.keys(SPOKEN), ...LISTEN_ONLY],
    speaks: Object.keys(SPOKEN),
    available: client.available,

    async transcribe(audio, ctx) {
      const config = {
        timestamps: true,
        ...(ctx.languages ? { language_codes: ctx.languages.map(baseLanguage) } : ctx.language ? { language_codes: baseLanguage(ctx.language) } : {}),
        ...(options.keyterms?.length ? { keyterms_prompt: options.keyterms } : {}),
      };
      const form = new FormData();
      form.append("config", new Blob([JSON.stringify(config)], { type: "application/json" }));
      const json = await client.transcribe<{ text?: string; words?: AssemblyAIWord[] }>(`https://sync${zone}.assemblyai.com/v1/transcribe`, audio, ctx, form, "audio", {
        "X-AAI-Model": options.model ?? "universal-3-6-pro",
      });
      return { text: json.text?.trim() ?? "", words: toWords(json.words), language: ctx.languages ? undefined : ctx.language };
    },

    listen(audio, ctx) {
      const params = new URLSearchParams({
        speech_model: options.liveModel ?? "assemblyai-stt-3-7-realtime-agent",
        encoding: "pcm_s16le",
        sample_rate: String(ctx.sampleRate),
      });
      const spoken = ctx.languages ?? (ctx.language ? [ctx.language] : []);
      if (spoken.length) params.set("language_codes", JSON.stringify(spoken.map(baseLanguage)));
      if (options.keyterms?.length) params.set("keyterms_prompt", JSON.stringify(options.keyterms));
      if (options.endpointingMs !== undefined) params.set("max_turn_silence", String(options.endpointingMs));
      if (options.voiceFocus) {
        params.set("voice_focus", options.voiceFocus);
        if (options.voiceFocusThreshold !== undefined) params.set("voice_focus_threshold", String(options.voiceFocusThreshold));
      }
      return client.stream<AssemblyAIMessage>(audio, ctx, {
        url: `wss://streaming${zone}.assemblyai.com/v3/ws?${params}`,
        probe: "https://api.assemblyai.com/v2/transcript?limit=1",
        end: (control) => control.send({ type: "Terminate" }),
        message(message, control) {
          if (message.type === "Begin") control.ready();
          else if (message.type === "Turn") {
            const text = message.transcript?.trim();
            if (!text) return;
            const words = toWords(message.words);
            const startMs = words[0]?.startMs ?? 0;
            control.push({ type: message.end_of_turn ? "final" : "partial", text, startMs, endMs: Math.max(startMs, words.at(-1)?.endMs ?? 0), words });
          } else if (message.type === "Termination") control.finish();
          else if (message.type === "Error") control.finish(streamError(message));
        },
      });
    },

    async *speak(text, ctx) {
      if (ctx.speed !== undefined && ctx.speed !== 1) throw client.unsupported("AssemblyAI cannot change the speed of its voices");
      const language = SPOKEN[ctx.language ? baseLanguage(ctx.language) : "en"];
      if (!language) throw client.unsupported(`AssemblyAI understands "${ctx.language}" but cannot speak it`);
      const voice = ctx.voice ?? options.voice;
      yield* client.speech(
        `https://tts.${options.region ?? "us"}.assemblyai.com/v1/speech`,
        { text, language, sample_rate: ctx.sampleRate, encoding: "pcm_s16le", ...(voice ? { voice_id: voice } : {}) },
        ctx.signal,
      );
    },
  });
}

/** AssemblyAI leaves out the times of words it could not place. Those sit where the word before them ended. */
function toWords(words: AssemblyAIWord[] | undefined): Word[] {
  let at = 0;
  return (words ?? []).map(({ text, start, end, confidence }) => {
    const startMs = start ?? at;
    at = Math.max(startMs, end ?? startMs);
    return { text, startMs, endMs: at, confidence };
  });
}

function streamError(message: AssemblyAIMessage): VoiceError {
  const code = message.error_code === 1008 ? "auth" : "provider_error";
  return new VoiceError(code, { provider: NAME, message: message.error ?? "Stream error" });
}

interface AssemblyAIWord {
  text: string;
  start?: number;
  end?: number;
  confidence?: number;
}

interface AssemblyAIMessage {
  type?: string;
  transcript?: string;
  end_of_turn?: boolean;
  words?: AssemblyAIWord[];
  error?: string;
  error_code?: number;
}
