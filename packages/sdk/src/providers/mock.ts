import { pcmToBytes } from "../audio/pcm.ts";
import { VoiceError, type VoiceErrorCode } from "../errors.ts";
import { createProvider } from "../provider/index.ts";
import type { Placement, Provider, TranscriptEvent, Voice } from "../types.ts";
import { sleep } from "../util/async.ts";

export interface MockOptions {
  /** Scripted transcripts. `transcribe` and per-turn transcription return them in order, whatever the audio. */
  transcripts?: string[];
  /** Makes the next call throw a VoiceError with this code (once). */
  fail?: VoiceErrorCode;
  /** Makes every call throw this code. Useful for testing fallbacks. */
  failAlways?: VoiceErrorCode;
  /** Name reported by the provider. Default `"mock"`. Set it to tell two mocks apart in a fallback chain. */
  name?: string;
  /** Where the mock claims to run. Default `"device"`. */
  placement?: Placement;
  /** What `available()` reports. Pass a string to simulate a provider that cannot run here. */
  available?: true | string;
  /** Artificial delay before each result, in milliseconds. */
  latencyMs?: number;
  /** Milliseconds of audio produced per character spoken. Default 60. */
  msPerCharacter?: number;
}

const MAGIC = [0x4d4f, 0x434b, 0x4155]; // "MO" "CK" "AU"
const VOICES: Voice[] = [
  { id: "mock-a", name: "Mock A", language: "en", gender: "female" },
  { id: "mock-b", name: "Mock B", language: "en", gender: "male" },
];

/**
 * An in-process provider for tests. No network, no key, every capability reported as supported.
 * It only "recognizes" audio made with `mock.audio(text)`.
 */
export const mock = Object.assign(
  (options: MockOptions = {}): Provider => {
    const script = options.transcripts ? [...options.transcripts] : undefined;
    let failNext = options.fail;
    const name = options.name ?? "mock";
    const latency = options.latencyMs ?? 0;
    const msPerChar = options.msPerCharacter ?? 60;

    const check = async (signal: AbortSignal) => {
      if (signal.aborted) throw signal.reason;
      if (latency) await sleep(latency, signal);
      if (options.failAlways) throw new VoiceError(options.failAlways, { provider: name });
      if (failNext) {
        const code = failNext;
        failNext = undefined;
        throw new VoiceError(code, { provider: name });
      }
    };

    return createProvider({
      name,
      placement: options.placement ?? "device",
      capabilities: {
        streamingStt: true,
        streamingTts: true,
        speechToSpeech: false,
        wordTimings: true,
        diarization: true,
        interruptions: true,
        voices: true,
      },
      sampleRates: { input: [16000], output: [16000] },
      turnMode: "batch",
      available: () => options.available ?? true,
      async transcribe(audio, ctx) {
        await check(ctx.signal);
        if (script?.length) return withWords(script.shift()!);
        return withWords(decodeMockAudio(audio) ?? "");
      },
      async *listen(audio, ctx): AsyncGenerator<TranscriptEvent> {
        await check(ctx.signal);
        if (script) {
          let at = 0;
          while (script.length) {
            const text = script.shift()!;
            const endMs = at + text.length * msPerChar;
            yield { type: "partial", text: text.split(" ").slice(0, Math.max(1, Math.ceil(text.split(" ").length / 2))).join(" "), startMs: at, endMs };
            yield { type: "final", text, startMs: at, endMs, words: withWords(text, at).words };
            at = endMs;
          }
          for await (const _ of audio) {
            // Drain the input so the caller's stream completes.
          }
          return;
        }
        // Without a script, find mock.audio markers in the stream.
        let pending = new Int16Array(0);
        let consumed = 0;
        for await (const chunk of audio) {
          const joined = new Int16Array(pending.length + chunk.length);
          joined.set(pending);
          joined.set(chunk, pending.length);
          let found: { text: string; start: number; end: number } | undefined;
          while ((found = findMockAudio(joined, 0)) && found.end <= joined.length) {
            const startMs = ((consumed + found.start) / 16000) * 1000;
            const endMs = ((consumed + found.end) / 16000) * 1000;
            yield { type: "partial", text: found.text, startMs, endMs };
            yield { type: "final", text: found.text, startMs, endMs, words: withWords(found.text, startMs).words };
            joined.fill(0, found.start, found.end);
          }
          // Keep a tail long enough to hold a marker split across chunks.
          const keep = Math.min(joined.length, 16000 * 30);
          consumed += joined.length - keep;
          pending = joined.slice(joined.length - keep);
        }
      },
      async *speak(text, ctx) {
        await check(ctx.signal);
        const total = Math.max(1, Math.round((text.length * msPerChar * ctx.sampleRate) / 1000));
        const chunk = Math.round(ctx.sampleRate / 10);
        for (let offset = 0; offset < total; offset += chunk) {
          if (ctx.signal.aborted) return;
          yield new Int16Array(Math.min(chunk, total - offset));
          await Promise.resolve();
        }
      },
      async listVoices() {
        return VOICES;
      },
      scriptedTurns() {
        if (!script) return undefined;
        return (async function* () {
          while (script.length) yield script.shift()!;
        })();
      },
    });
  },
  {
    /**
     * Fake audio bytes (PCM16, 16 kHz) that mock transcribes back to `text`. The samples are loud
     * enough for voice activity detection to treat them as speech.
     */
    audio(text: string): Uint8Array {
      return pcmToBytes(encodeMockAudio(text));
    },
    /** The same as `mock.audio`, as samples. */
    samples(text: string): Int16Array {
      return encodeMockAudio(text);
    },
  },
);

function encodeMockAudio(text: string): Int16Array {
  const bytes = new TextEncoder().encode(text);
  // Header, length, payload, then a loud tone so the clip lasts about as long as the words would.
  const speechSamples = Math.max(16000 * 0.4, text.length * 960);
  const out = new Int16Array(MAGIC.length + 1 + bytes.length + speechSamples);
  out.set(MAGIC);
  out[MAGIC.length] = bytes.length;
  for (let i = 0; i < bytes.length; i++) out[MAGIC.length + 1 + i] = 1000 + bytes[i] * 64;
  for (let i = MAGIC.length + 1 + bytes.length; i < out.length; i++) out[i] = Math.round(Math.sin(i / 6) * 9000);
  return out;
}

function findMockAudio(pcm: Int16Array, from: number): { text: string; start: number; end: number } | undefined {
  for (let i = from; i + MAGIC.length < pcm.length; i++) {
    if (pcm[i] !== MAGIC[0] || pcm[i + 1] !== MAGIC[1] || pcm[i + 2] !== MAGIC[2]) continue;
    const length = pcm[i + MAGIC.length];
    const start = i + MAGIC.length + 1;
    if (length < 0 || start + length > pcm.length) return { text: "", start: i, end: Number.MAX_SAFE_INTEGER };
    const bytes = new Uint8Array(length);
    for (let k = 0; k < length; k++) bytes[k] = (pcm[start + k] - 1000) / 64;
    return { text: new TextDecoder().decode(bytes), start: i, end: start + length };
  }
  return undefined;
}

/** Finds every mock.audio marker in a clip and joins their text. */
function decodeMockAudio(pcm: Int16Array): string | undefined {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const found = findMockAudio(pcm, from);
    if (!found || found.end > pcm.length) break;
    if (found.text) parts.push(found.text);
    from = found.end;
  }
  return parts.length ? parts.join(" ") : undefined;
}

function withWords(text: string, offsetMs = 0) {
  let at = offsetMs;
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const startMs = at;
      at += Math.max(120, word.length * 60);
      return { text: word, startMs, endMs: at, confidence: 1 };
    });
  return { text, words };
}

