import { errorFromStatus, VoiceError } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider, Voice, Word } from "../types.ts";
import { baseLanguage, cloudClient, voiceLanguage, type CloudOptions } from "./cloud.ts";

export interface CartesiaOptions extends CloudOptions {
  /** Speech-to-text model for finished clips. Default `"ink-whisper"`, or `liveModel` when the session has several languages. */
  model?: string;
  /**
   * Speech-to-text model for `listen`. By default `"ink-2"` for the languages it knows (English, French, Hindi,
   * Japanese and Spanish) and `"ink-preview"` for the others.
   */
  liveModel?: string;
  /** Text-to-speech model. Default `"sonic-3.6"`. */
  voiceModel?: string;
  /** Voice ID for every language. By default each language gets a voice made for it. */
  voice?: string;
  /** Names or terms to listen for in `listen`. */
  keyterms?: string[];
  /** Default `https://api.cartesia.ai`. */
  baseUrl?: string;
}

const NAME = "cartesia";
const VERSION = "2026-08-14";
const INK_2 = ["en", "fr", "hi", "ja", "es"];
const SKYLAR = "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4";
/** The languages Cartesia speaks. Where it has no voice made for one, an English voice speaks it. */
const VOICES: Record<string, string> = {
  en: SKYLAR,
  de: "57a3a9e0-a91c-4c94-a2bb-e6cbab3ae649",
  es: "3597a26f-80ef-4bd5-8101-9699bc764917",
  fr: "c6ccfe32-6bee-484a-a8a2-7a51bee93f99",
  ja: "7ca2afba-a719-4f06-9af2-ea2b8e3cf14c",
  pt: "8a6d0b8e-8cd8-4952-a41e-b7af18662135",
  zh: "0f5ac064-30c7-4cf6-8748-d275f682a0d5",
  hi: "ce45ddca-5f4b-4047-ada3-3fce2bc78acd",
  ko: "1a602be4-3b57-4bef-a270-dfa5efed0541",
  it: "526ab945-9cbf-4bd2-9c72-3833d55d4c68",
  nl: "da743a82-ddf2-4d9b-8eb8-ff67ca0b138e",
  pl: "d358377a-cd1d-45c5-abd0-701314e36cbe",
  ru: "1e4176b1-3db9-44d6-a601-4fe68b041942",
  sv: "f4d8ad0e-ad3a-4c37-b99d-ff28e366781b",
  tr: "fa7bfcdc-603c-4bf1-a600-a371400d2f8c",
  tl: "6d14ac2a-4dda-46f8-bd6f-0722db08ec00",
  bg: SKYLAR,
  ro: "26aa0590-65e4-436e-8dd9-b02e6caa5a37",
  ar: "f9f9f472-6247-4403-9abe-616f7c407c63",
  cs: "82db1f84-5b96-4364-b04a-4c7ff80e2f8a",
  el: "f75d734d-31af-43e9-ba7c-e82b0697708e",
  fi: "2835e382-643b-4ac6-8f6c-74df549a7ad0",
  hr: "e81f3031-d855-4b5d-93db-beedfa00804e",
  ms: "2a821a6d-33eb-41bd-96e2-e3aaaf645ccc",
  sk: "66f52369-ed35-4ee0-9cc8-1eceb2b0ed7d",
  da: "a466f9e2-28eb-4bb7-925c-8e8984950700",
  ta: "19f28c21-ae34-499f-b64a-f7b09cd9b516",
  uk: "7246935f-0668-4490-a403-309608178d8d",
  hu: "42e4da1d-34d8-4fe0-8fc6-086afd6df348",
  no: SKYLAR,
  vi: "311de63c-7fb4-4a21-b920-a006550b3c98",
  bn: "9c35520a-73f9-4c9e-b6c6-69027a3819bd",
  th: "4ff0f045-c140-4aa3-9210-529083f86fca",
  he: "ebc02c0d-61fd-48f2-a6c9-0d6683b7d466",
  ka: "feecae48-b6de-4ad8-b199-388acfd5dc48",
  id: "04b567df-2923-4b0c-896b-4b7df0a07e1a",
  te: "82c2afc8-ebbc-4802-8ccf-036dc0fa1e3b",
  gu: "5ef8514d-954b-4f57-a8c8-c211c0dba93a",
  kn: SKYLAR,
  ml: SKYLAR,
  mr: SKYLAR,
  pa: "9bf2ddcd-bb35-4e90-81b3-21c8183b24f4",
  or: "998c6d1b-0bd0-4d27-bce7-ed030e3c9e6c",
  ur: "41e97793-a58d-40b7-8430-83465e186f94",
};

/** Cartesia speech-to-text (Ink) and text-to-speech (Sonic) in 44 languages. */
export function cartesia(options: CartesiaOptions = {}): Provider {
  const base = (options.baseUrl ?? "https://api.cartesia.ai").replace(/\/$/, "");
  const client = cloudClient(NAME, "CARTESIA_API_KEY", options, (key) => ({ Authorization: `Bearer ${key}`, "Cartesia-Version": VERSION }));

  const provider: Provider = createProvider({
    name: NAME,
    capabilities: { streamingStt: true, streamingTts: true, wordTimings: true, voices: true },
    sampleRates: { input: [16000, 24000, 8000, 48000], output: [24000, 16000, 8000, 48000, 22050] },
    languages: [...Object.keys(VOICES), "yue"],
    speaks: Object.keys(VOICES),
    available: client.available,

    async transcribe(audio, ctx) {
      // Ink Whisper takes Hindi for English unless it is told the language, and then writes a translation.
      if (ctx.languages && !options.model) {
        const texts: string[] = [];
        const words: Word[] = [];
        const clip = (async function* () {
          yield audio;
        })();
        for await (const event of provider.listen!(clip, ctx)) {
          if (event.type !== "final") continue;
          texts.push(event.text);
          words.push(...(event.words ?? []));
        }
        return { text: texts.join(" "), words };
      }
      const form = new FormData();
      form.set("model", options.model ?? "ink-whisper");
      if (ctx.language && !ctx.languages) form.set("language", baseLanguage(ctx.language));
      form.append("timestamp_granularities[]", "word");
      const json = await client.transcribe<{ text?: string; language?: string; words?: CartesiaWord[] }>(`${base}/stt`, audio, ctx, form);
      return { text: json.text?.trim() ?? "", words: toWords(json.words), language: json.language ?? undefined };
    },

    async *listen(audio, ctx) {
      const spoken = (ctx.languages ?? (ctx.language ? [ctx.language] : [])).map(baseLanguage);
      const language = spoken.length === 1 ? spoken[0] : undefined;
      if (spoken.includes("hr")) throw client.unsupported("Cartesia cannot transcribe Croatian live");
      const model = options.liveModel ?? (spoken.every((code) => INK_2.includes(code)) ? "ink-2" : "ink-preview");
      const params = new URLSearchParams({ model, encoding: "pcm_s16le", sample_rate: String(ctx.sampleRate), cartesia_version: VERSION });
      // Ink 2 always finds out the language by itself and refuses hints.
      if (language && model !== "ink-2") params.set("language_hint", language);
      for (const term of options.keyterms ?? []) params.append("keyterm", term);
      let turnStartMs = 0;
      yield* client.stream<CartesiaMessage>(audio, ctx, {
        url: `${base.replace(/^http/, "ws")}/stt/turns/websocket?${params}`,
        probe: `${base}/voices?limit=1`,
        endsByClosing: true,
        end: (control) => control.send({ type: "close" }),
        message(message, control) {
          if (message.type === "connected") control.ready();
          else if (message.type === "turn.start") turnStartMs = control.heardMs;
          else if (message.type === "turn.update" || message.type === "turn.end") {
            const text = message.transcript?.trim();
            if (!text) return;
            const words = toWords(message.words);
            // Ink 2 gives no times, so those are when its messages arrived.
            const startMs = words[0]?.startMs ?? turnStartMs;
            control.push({
              type: message.type === "turn.end" ? "final" : "partial",
              text,
              startMs,
              endMs: Math.max(startMs, words.at(-1)?.endMs ?? control.heardMs),
              ...(words.length ? { words } : {}),
            });
          } else if (message.type === "error") {
            const code = message.status_code ? errorFromStatus(message.status_code, NAME).code : "provider_error";
            control.finish(new VoiceError(code, { provider: NAME, status: message.status_code, message: message.message ?? message.title ?? "Stream error" }));
          }
        },
      });
    },

    async *speak(text, ctx) {
      const language = ctx.language ? baseLanguage(ctx.language) : "en";
      const voice = ctx.voice ?? options.voice ?? VOICES[voiceLanguage(ctx)];
      if (!voice) throw client.unsupported(`Cartesia cannot speak "${ctx.language}"`);
      const speed = ctx.speed ?? 1;
      if (speed < 0.6 || speed > 1.5) throw client.unsupported("speed must be between 0.6 and 1.5");
      yield* client.speech(
        `${base}/tts/bytes`,
        {
          model_id: options.voiceModel ?? "sonic-3.6",
          transcript: text,
          voice,
          language,
          output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: ctx.sampleRate },
          ...(speed !== 1 ? { generation_config: { speed } } : {}),
        },
        ctx.signal,
      );
    },

    async listVoices({ signal }): Promise<Voice[]> {
      const voices: Voice[] = [];
      let after: string | undefined;
      do {
        const page = await client.json<CartesiaVoices>(`${base}/voices?limit=100${after ? `&starting_after=${after}` : ""}`, signal);
        for (const { id, name, language, gender } of page.data ?? []) {
          voices.push({ id, name, language, ...(gender === "feminine" ? { gender: "female" } : gender === "masculine" ? { gender: "male" } : {}) });
        }
        after = page.has_more ? page.data?.at(-1)?.id : undefined;
      } while (after);
      return voices;
    },
  });
  return provider;
}

function toWords(words: CartesiaWord[] | undefined): Word[] {
  return (words ?? []).map((word) => ({ text: word.word.trim(), startMs: Math.round(word.start * 1000), endMs: Math.round(word.end * 1000) }));
}

interface CartesiaWord {
  word: string;
  start: number;
  end: number;
}

interface CartesiaMessage {
  type?: string;
  transcript?: string;
  words?: CartesiaWord[];
  title?: string;
  message?: string;
  status_code?: number;
}

interface CartesiaVoices {
  data?: { id: string; name: string; language: string; gender?: string }[];
  has_more?: boolean;
}
