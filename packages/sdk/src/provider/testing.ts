import { decodeClip } from "../audio/input.ts";
import { msToSamples } from "../audio/pcm.ts";
import { isAbortError, VoiceError } from "../errors.ts";
import { createSession } from "../session.ts";
import type { Provider, ProviderContext, TranscriptEvent } from "../types.ts";
import { isAsyncIterable } from "../util/async.ts";

export interface ConformanceFixture {
  /** WAV bytes, or raw PCM16 mono at 16 kHz. */
  audio: Uint8Array;
  /** What the clip says. Compared loosely: case, punctuation and up to `tolerance` of the words may differ. */
  text: string;
}

export interface ConformanceOptions {
  /** A directory of `name.wav` + `name.txt` pairs (Node and Bun), or fixtures in memory. */
  audio?: string | ConformanceFixture[];
  /** Fraction of words allowed to differ from a fixture's text. Default 0.25. */
  tolerance?: number;
  /** Check names to skip. */
  skip?: string[];
  /** Per-check time limit. Default 30 s (model downloads can be slow). */
  timeoutMs?: number;
}

export interface ConformanceResult {
  name: string;
  status: "passed" | "failed" | "skipped";
  ms: number;
  error?: string;
}

export interface ConformanceReport {
  provider: string;
  ok: boolean;
  results: ConformanceResult[];
}

export class ConformanceError extends Error {
  readonly report: ConformanceReport;

  constructor(report: ConformanceReport) {
    const failed = report.results.filter((r) => r.status === "failed");
    super(`${report.provider} failed ${failed.length} conformance check(s):\n${failed.map((r) => `  - ${r.name}: ${r.error}`).join("\n")}`);
    this.name = "ConformanceError";
    this.report = report;
  }
}

/**
 * Runs the shared provider test suite. Resolves with a report when every check passes and throws a
 * `ConformanceError` listing the failures otherwise, so it works inside any test runner.
 */
export async function conformance(provider: Provider, options: ConformanceOptions = {}): Promise<ConformanceReport> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const skip = new Set(options.skip ?? []);
  const results: ConformanceResult[] = [];
  const fixtures = await loadFixtures(options.audio);

  const check = async (name: string, applies: boolean, body: () => Promise<void>) => {
    if (!applies || skip.has(name)) {
      results.push({ name, status: "skipped", ms: 0 });
      return;
    }
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        body(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs);
        }),
      ]);
      results.push({ name, status: "passed", ms: Date.now() - started });
    } catch (error) {
      results.push({ name, status: "failed", ms: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
    } finally {
      clearTimeout(timer);
    }
  };

  const ctx = (sampleRate = 16000, signal = new AbortController().signal): ProviderContext => ({
    signal,
    sampleRate,
    encoding: "pcm16",
  });
  const inputRate = provider.sampleRates?.input?.[0] ?? 16000;
  const outputRate = provider.sampleRates?.output?.[0] ?? 16000;
  const silence = new Int16Array(msToSamples(1000, inputRate));
  const stt = !!(provider.transcribe || provider.listen);

  await check("declares a name, placement and boolean capabilities", true, async () => {
    assert(typeof provider.name === "string" && provider.name.length > 0, "name must be a non-empty string");
    assert(["device", "server", "cloud"].includes(provider.placement), `placement "${provider.placement}" is not device, server or cloud`);
    for (const [key, value] of Object.entries(provider.capabilities)) {
      assert(typeof value === "boolean", `capabilities.${key} must be a boolean`);
    }
    assert(!!(provider.transcribe || provider.listen || provider.speak || provider.vad), "implements no stage");
  });

  await check("available() returns true or a reason", true, async () => {
    const verdict = provider.available ? await provider.available() : true;
    assert(verdict === true || (typeof verdict === "string" && verdict.length > 0), "available() must return true or a non-empty string");
  });

  await check("transcribe returns a string for silence", !!provider.transcribe, async () => {
    const result = await provider.transcribe!(silence, ctx(inputRate));
    assert(typeof result.text === "string", "text must be a string");
    for (const word of result.words ?? []) {
      assert(typeof word.text === "string" && word.startMs <= word.endMs, "words need text and startMs <= endMs");
    }
  });

  await check("transcribe rejects when the signal is already aborted", !!provider.transcribe, async () => {
    const controller = new AbortController();
    controller.abort();
    let threw = false;
    try {
      await provider.transcribe!(silence, ctx(inputRate, controller.signal));
    } catch (error) {
      threw = isAbortError(error) || VoiceError.is(error);
    }
    assert(threw, "an aborted call must reject with the abort reason or a VoiceError");
  });

  await check("listen yields well-formed events and ends with the input", !!provider.listen, async () => {
    async function* chunks() {
      for (let i = 0; i < 10; i++) yield silence.subarray(0, silence.length / 10);
    }
    const events: TranscriptEvent[] = [];
    for await (const event of provider.listen!(chunks(), ctx(inputRate))) events.push(event);
    for (const event of events) {
      assert(event.type === "partial" || event.type === "final", `bad event type ${String(event.type)}`);
      assert(typeof event.text === "string" && event.startMs <= event.endMs, "events need text and startMs <= endMs");
    }
  });

  for (const [i, fixture] of fixtures.entries()) {
    await check(`transcribes fixture ${i + 1} ("${fixture.text.slice(0, 40)}")`, stt, async () => {
      await using session = await createSession({ stt: provider });
      const result = await session.transcribe(fixture.audio);
      assert(result.ok, `expected ok, got ${result.reason}`);
      const distance = wordDistance(result.text, fixture.text);
      assert(distance <= (options.tolerance ?? 0.25), `heard "${result.text}" (${Math.round(distance * 100)}% of words differ)`);
    });
  }

  await check("speak returns PCM16 audio of a plausible length", !!provider.speak, async () => {
    const pcm = await collect(provider.speak!("Hello. This is a test.", { ...ctx(outputRate) }));
    assert(pcm.length > 0, "no audio");
    const seconds = pcm.length / outputRate;
    assert(seconds > 0.2 && seconds < 20, `audio lasts ${seconds.toFixed(2)} s for 22 characters`);
  });

  await check("speak stops when aborted", !!provider.speak, async () => {
    const controller = new AbortController();
    const output = provider.speak!("This sentence is long enough that synthesis takes a moment to finish.", ctx(outputRate, controller.signal));
    controller.abort();
    try {
      await collect(output);
    } catch (error) {
      assert(isAbortError(error) || VoiceError.is(error), `unexpected error type: ${String(error)}`);
    }
  });

  await check("listVoices returns ids, names and languages", !!provider.listVoices, async () => {
    const voices = await provider.listVoices!({ signal: new AbortController().signal });
    assert(Array.isArray(voices), "must return an array");
    for (const voice of voices) {
      assert(typeof voice.id === "string" && typeof voice.name === "string" && typeof voice.language === "string", "voices need id, name and language");
    }
  });

  await check("vad scores frames between 0 and 1", !!provider.vad, async () => {
    const model = await provider.vad!({ signal: new AbortController().signal });
    assert(model.frameSize > 0 && model.sampleRate > 0, "frameSize and sampleRate must be positive");
    const quiet = await model.process(new Float32Array(model.frameSize));
    assert(typeof quiet === "number" && quiet >= 0 && quiet <= 1, `silence scored ${quiet}`);
    model.reset();
    await model.close?.();
  });

  await check("works inside a session", stt || !!provider.speak, async () => {
    await using session = await createSession(provider);
    if (provider.speak) {
      const spoken = await session.speak("Testing.");
      assert(spoken.audio.length > 0, "session.speak returned no audio");
    }
    if (provider.transcribe || provider.listen) {
      const heard = await session.transcribe(new Uint8Array(msToSamples(500, session.sampleRate) * 2));
      assert(typeof heard.ok === "boolean", "session.transcribe must resolve a result");
    }
  });

  const report = { provider: provider.name, ok: results.every((r) => r.status !== "failed"), results };
  if (!report.ok) throw new ConformanceError(report);
  return report;
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function collect(output: AsyncIterable<Int16Array> | Promise<Int16Array>): Promise<Int16Array> {
  if (!isAsyncIterable<Int16Array>(output)) return output;
  const chunks: Int16Array[] = [];
  for await (const chunk of output) {
    assert(chunk instanceof Int16Array, "speak must yield Int16Array chunks");
    chunks.push(chunk);
  }
  const out = new Int16Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function normalize(text: string): string[] {
  // Marks (\p{M}) are the vowel signs of Hindi and many other languages, so words differ by them.
  return text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);
}

/** Word-level edit distance divided by the expected word count. */
export function wordDistance(heard: string, expected: string): number {
  const a = normalize(heard);
  const b = normalize(expected);
  if (!b.length) return a.length ? 1 : 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length] / b.length;
}

async function loadFixtures(source: ConformanceOptions["audio"]): Promise<ConformanceFixture[]> {
  if (!source) return [];
  if (Array.isArray(source)) return source;
  const fs = (await import(/* @vite-ignore */ "node:fs/promises" as string)) as {
    readdir(path: string): Promise<string[]>;
    readFile(path: string, encoding?: string): Promise<Uint8Array | string>;
  };
  const files = await fs.readdir(source);
  const fixtures: ConformanceFixture[] = [];
  for (const file of files.filter((f) => f.endsWith(".wav")).sort()) {
    const base = file.slice(0, -4);
    if (!files.includes(`${base}.txt`)) continue;
    const audio = (await fs.readFile(`${source}/${file}`)) as Uint8Array;
    decodeClip(audio, { encoding: "pcm16", sampleRate: 16000 });
    const text = String(await fs.readFile(`${source}/${base}.txt`, "utf8")).trim();
    fixtures.push({ audio: new Uint8Array(audio), text });
  }
  return fixtures;
}
