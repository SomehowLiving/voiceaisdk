import { pcmToBytes, samplesToMs } from "../audio/pcm.ts";
import { Resampler } from "../audio/resample.ts";
import { VoiceError } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Provider, ProviderContext } from "../types.ts";
import { encodeBase64 } from "../util/socket.ts";
import { energyVad, SpeechSegmenter } from "../vad.ts";
import { baseLanguage, cloudClient, type CloudOptions, type StreamControl } from "./cloud.ts";

export interface OpenAIOptions extends CloudOptions {
  /** Model for finished clips. Default `"gpt-transcribe"`. */
  model?: string;
  /** Model for `listen`. Default `"gpt-live-transcribe"`. */
  liveModel?: string;
  /** Names or terms to listen for. */
  keyterms?: string[];
  /** Silence in ms after which an utterance ends in `listen`. Default 500. */
  endpointingMs?: number;
  /** Default `https://api.openai.com`. */
  baseUrl?: string;
}

const NAME = "openai";
/** OpenAI refuses to transcribe less than this. */
const MIN_COMMIT_MS = 100;

/**
 * OpenAI speech-to-text, for clips and live. It does not speak: OpenAI shuts down its text-to-speech models on
 * 6 January 2027 and replaces them with a conversational model, which may not say exactly what it is given.
 */
export function openai(options: OpenAIOptions = {}): Provider {
  const base = (options.baseUrl ?? "https://api.openai.com").replace(/\/$/, "");
  const client = cloudClient(NAME, "OPENAI_API_KEY", options, (key) => ({ Authorization: `Bearer ${key}` }));

  return createProvider({
    name: NAME,
    capabilities: { streamingStt: true },
    sampleRates: { input: [24000] },
    available: client.available,

    async transcribe(audio, ctx) {
      const form = new FormData();
      form.set("model", options.model ?? "gpt-transcribe");
      for (const language of spoken(ctx)) form.append("languages[]", language);
      for (const term of options.keyterms ?? []) form.append("keywords[]", term);
      const json = await client.transcribe<{ text?: string; languages?: { code: string }[] }>(`${base}/v1/audio/transcriptions`, audio, ctx, form);
      return { text: json.text?.trim() ?? "", language: json.languages?.[0]?.code };
    },

    listen(audio, ctx) {
      // The live model does not look for the ends of sentences, so pauses are found here and committed.
      const segmenter = new SpeechSegmenter(energyVad(), { silenceMs: options.endpointingMs ?? 500 });
      const toVad = new Resampler(ctx.sampleRate, segmenter.model.sampleRate);
      const turns: Turn[] = [];
      const partials = new Map<string, string>();
      let sentMs = 0;
      let committedMs = 0;

      const commit = (control: StreamControl) => {
        turns.push({ startMs: Math.round(committedMs), endMs: Math.round(sentMs) });
        committedMs = sentMs;
        control.send({ type: "input_audio_buffer.commit" });
      };
      /** Turns can be finished out of order, and are passed on in order. */
      const settle = (control: StreamControl) => {
        while (turns.length && turns[0].text !== undefined) {
          const { text, startMs, endMs } = turns.shift()!;
          if (text) control.push({ type: "final", text, startMs, endMs });
        }
        if (control.ended && !turns.length) control.finish();
      };

      return client.stream<OpenAIMessage>(audio, ctx, {
        url: `${base.replace(/^http/, "ws")}/v1/realtime?intent=transcription`,
        probe: `${base}/v1/models`,
        hello: {
          type: "session.update",
          session: {
            type: "transcription",
            audio: {
              input: {
                format: { type: "audio/pcm", rate: ctx.sampleRate },
                transcription: {
                  model: options.liveModel ?? "gpt-live-transcribe",
                  ...(spoken(ctx).length ? { languages: spoken(ctx) } : {}),
                  ...(options.keyterms?.length ? { keywords: options.keyterms } : {}),
                },
                turn_detection: null,
              },
            },
          },
        },
        encode: (pcm) => JSON.stringify({ type: "input_audio_buffer.append", audio: encodeBase64(pcmToBytes(pcm)) }),
        async sending(pcm, control) {
          const pauses = (await segmenter.push(toVad.process(pcm))).some((event) => event.type === "end");
          if (pauses && sentMs - committedMs >= MIN_COMMIT_MS) commit(control);
          sentMs += samplesToMs(pcm.length, ctx.sampleRate);
        },
        end(control) {
          if (sentMs - committedMs >= MIN_COMMIT_MS) commit(control);
          settle(control);
        },
        message(message, control) {
          const id = message.item_id ?? "";
          switch (message.type) {
            case "session.updated":
              return control.ready();
            case "input_audio_buffer.committed": {
              const turn = turns.find((candidate) => candidate.id === undefined);
              if (turn) turn.id = id;
              return;
            }
            case "conversation.item.input_audio_transcription.delta": {
              const text = (partials.get(id) ?? "") + (message.delta ?? "");
              partials.set(id, text);
              const turn = turns.find((candidate) => candidate.id === id);
              if (text.trim()) control.push({ type: "partial", text: text.trim(), startMs: turn?.startMs ?? Math.round(committedMs), endMs: turn?.endMs ?? Math.round(sentMs) });
              return;
            }
            case "conversation.item.input_audio_transcription.completed": {
              partials.delete(id);
              const turn = turns.find((candidate) => candidate.id === id) ?? turns.find((candidate) => candidate.text === undefined);
              if (turn) turn.text = message.transcript?.trim() ?? "";
              return settle(control);
            }
            case "conversation.item.input_audio_transcription.failed":
            case "error":
              return control.finish(streamError(message.error));
          }
        },
      });
    },
  });
}

function streamError(error: OpenAIMessage["error"]): VoiceError {
  const kind = `${error?.type} ${error?.code}`;
  const code = /quota|rate_limit|credit/.test(kind) ? "rate_limited" : /auth|api_key/.test(kind) ? "auth" : "provider_error";
  return new VoiceError(code, { provider: NAME, message: error?.message ?? "Stream error" });
}

interface Turn {
  startMs: number;
  endMs: number;
  /** OpenAI's name for this turn, known once it confirms the commit. */
  id?: string;
  text?: string;
}

interface OpenAIMessage {
  type?: string;
  item_id?: string;
  delta?: string;
  transcript?: string;
  error?: { type?: string; code?: string; message?: string };
}

function spoken({ language, languages }: ProviderContext): string[] {
  return (languages ?? (language ? [language] : [])).map(baseLanguage);
}
