import { pcmToBytes } from "../audio/pcm.ts";
import { VoiceError, type VoiceErrorCode } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider, Voice, Word } from "../types.ts";
import { encodeBase64 } from "../util/socket.ts";
import { baseLanguage, cloudClient, type CloudOptions } from "./cloud.ts";

export interface ElevenLabsOptions extends CloudOptions {
  /** Speech-to-text model for finished clips. Default `"scribe_v3"`. */
  model?: string;
  /** Speech-to-text model for `listen`. Default `"scribe_v3_live"`. */
  liveModel?: string;
  /** Text-to-speech model. Default `"eleven_v4_turbo"`. */
  voiceModel?: string;
  /** Voice ID. Default Talia, `"OZ0L6eISlOejga3XjDFt"`, who speaks every language. */
  voice?: string;
  /** Up to 100 names or terms to listen for. ElevenLabs charges 20% more for transcripts that use them. */
  keyterms?: string[];
  /** Silence in ms after which ElevenLabs ends an utterance in `listen`, from 192 to 3000. Default 300. */
  endpointingMs?: number;
  /** Default `https://api.elevenlabs.io`. */
  baseUrl?: string;
}

const NAME = "elevenlabs";
/** One of ElevenLabs' permanent voices. Its older "default" voices expire on 31 December 2026. */
const VOICE = "OZ0L6eISlOejga3XjDFt";
/** Another transcript can follow the first one after the last commit: this soon, or later if a recording was sent at once. */
const LAST_COMMIT_MS = 400;
const LAST_COMMIT_BEHIND_MS = 2000;
const ERRORS: Record<string, VoiceErrorCode> = {
  auth_error: "auth",
  unaccepted_terms: "auth",
  quota_exceeded: "rate_limited",
  rate_limited: "rate_limited",
  commit_throttled: "rate_limited",
  queue_overflow: "rate_limited",
  resource_exhausted: "rate_limited",
  session_time_limit_exceeded: "timeout",
  error: "provider_error",
  transcriber_error: "provider_error",
  input_error: "provider_error",
  invalid_request: "provider_error",
  chunk_size_exceeded: "provider_error",
  insufficient_audio_activity: "provider_error",
};

/** ElevenLabs speech-to-text (clips and live) and text-to-speech in more than 90 languages. */
export function elevenlabs(options: ElevenLabsOptions = {}): Provider {
  const base = (options.baseUrl ?? "https://api.elevenlabs.io").replace(/\/$/, "");
  const client = cloudClient(NAME, "ELEVENLABS_API_KEY", options, (key) => ({ "xi-api-key": key }));

  return createProvider({
    name: NAME,
    capabilities: { streamingStt: true, streamingTts: true, wordTimings: true, voices: true },
    sampleRates: { input: [16000, 24000, 8000, 48000], output: [24000, 16000, 22050, 8000] },
    available: client.available,

    async transcribe(audio, ctx) {
      const form = new FormData();
      form.set("model_id", options.model ?? "scribe_v3");
      // Otherwise laughter and noises appear in the text as "(laughs)".
      form.set("tag_audio_events", "false");
      if (ctx.language && !ctx.languages) form.set("language_code", baseLanguage(ctx.language));
      for (const term of options.keyterms ?? []) form.append("keyterms", term);
      const json = await client.transcribe<ElevenLabsTranscript>(`${base}/v1/speech-to-text`, audio, ctx, form);
      return { text: json.text?.trim() ?? "", words: toWords(json.words), language: json.language_code };
    },

    listen(audio, ctx) {
      const params = new URLSearchParams({
        model_id: options.liveModel ?? "scribe_v3_live",
        audio_format: `pcm_${ctx.sampleRate}`,
        commit_strategy: "vad",
        vad_silence_threshold_secs: String((options.endpointingMs ?? 300) / 1000),
        include_timestamps: "true",
      });
      if (ctx.languages) {
        for (const language of ctx.languages) params.append("secondary_languages", baseLanguage(language));
        params.set("include_language_detection", "true");
      } else if (ctx.language) params.set("language_code", baseLanguage(ctx.language));
      for (const term of options.keyterms ?? []) params.append("keyterms", term);
      const chunk = (pcm: Int16Array, commit: boolean) =>
        JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: encodeBase64(pcmToBytes(pcm)), commit, sample_rate: ctx.sampleRate });
      let lastEndMs = 0;
      let quiet: ReturnType<typeof setTimeout> | undefined;
      return client.stream<ElevenLabsMessage>(audio, ctx, {
        url: `${base.replace(/^http/, "ws")}/v1/speech-to-text/realtime?${params}`,
        encode: (pcm) => chunk(pcm, false),
        end: (control) => control.send(chunk(new Int16Array(0), true)),
        message(message, control) {
          const kind = message.message_type ?? "";
          clearTimeout(quiet);
          const text = message.text?.trim() ?? "";
          if (kind === "session_started") control.ready();
          else if (kind === "partial_transcript" && text) control.push({ type: "partial", text, startMs: lastEndMs, endMs: Math.max(lastEndMs, control.heardMs) });
          else if (kind === "committed_transcript_with_timestamps") {
            const words = toWords(message.words);
            if (text) {
              const startMs = words[0]?.startMs ?? lastEndMs;
              lastEndMs = Math.max(startMs, words.at(-1)?.endMs ?? control.heardMs);
              control.push({ type: "final", text, startMs, endMs: lastEndMs, words, ...(message.language_code ? { language: message.language_code } : {}) });
            }
            if (!control.ended) return;
            // Every commit is answered, also when nothing was said since the one before.
            if (!text) control.finish();
            else quiet = setTimeout(() => control.finish(), control.behind ? LAST_COMMIT_BEHIND_MS : LAST_COMMIT_MS);
          } else if (ERRORS[kind]) {
            control.finish(new VoiceError(ERRORS[kind], { provider: NAME, message: message.error ?? kind }));
          }
        },
      });
    },

    async *speak(text, ctx) {
      const speed = ctx.speed ?? 1;
      if (speed < 0.7 || speed > 1.2) throw client.unsupported("speed must be between 0.7 and 1.2");
      const voice = ctx.voice ?? options.voice ?? VOICE;
      yield* client.speech(
        `${base}/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=pcm_${ctx.sampleRate}`,
        {
          text,
          model_id: options.voiceModel ?? "eleven_v4_turbo",
          ...(ctx.language ? { language_code: baseLanguage(ctx.language) } : {}),
          ...(speed !== 1 ? { voice_settings: { speed } } : {}),
        },
        ctx.signal,
      );
    },

    async listVoices({ signal }): Promise<Voice[]> {
      const { voices } = await client.json<{ voices?: ElevenLabsVoice[] }>(`${base}/v2/voices?page_size=100`, signal);
      return (voices ?? []).map(({ voice_id, name, labels }) => ({
        id: voice_id,
        name,
        language: labels?.language ?? "en",
        ...(labels?.gender === "male" || labels?.gender === "female" ? { gender: labels.gender } : {}),
      }));
    },
  });
}

/** ElevenLabs lists the spaces between words too. */
function toWords(words: ElevenLabsWord[] | null | undefined): Word[] {
  return (words ?? [])
    .filter((word) => (word.type ?? "word") === "word")
    .map((word) => ({
      text: word.text,
      startMs: Math.round((word.start ?? 0) * 1000),
      endMs: Math.round((word.end ?? word.start ?? 0) * 1000),
      ...(word.logprob === undefined ? {} : { confidence: Math.exp(word.logprob) }),
    }));
}

interface ElevenLabsWord {
  text: string;
  type?: string;
  start?: number;
  end?: number;
  logprob?: number;
}

interface ElevenLabsTranscript {
  text?: string;
  language_code?: string;
  words?: ElevenLabsWord[];
}

interface ElevenLabsMessage {
  message_type?: string;
  text?: string;
  language_code?: string;
  words?: ElevenLabsWord[] | null;
  error?: string;
}

interface ElevenLabsVoice {
  voice_id: string;
  name: string;
  labels?: Record<string, string>;
}
