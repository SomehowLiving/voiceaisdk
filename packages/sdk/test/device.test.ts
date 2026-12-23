import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pcmToBytes } from "../src/audio/pcm.ts";
import { device, type KokoroModule, type OrtModule, type OrtTensor, type TransformersModule } from "../src/device/index.ts";
import { createSession } from "../src/index.ts";
import { conformance } from "../src/provider/testing.ts";
import { mock } from "../src/providers/mock.ts";
import { tone } from "./helpers.ts";

/** Records what the Silero adapter feeds ONNX Runtime and answers like the real model. */
function fakeOrt() {
  const feeds: Record<string, OrtTensor>[] = [];
  let created: { model: Uint8Array | ArrayBuffer | string; options: unknown } | undefined;
  class Tensor implements OrtTensor {
    readonly type: string;
    readonly data: Float32Array | BigInt64Array;
    readonly dims: readonly number[];
    constructor(type: string, data: Float32Array | BigInt64Array, dims: readonly number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
  }
  const ort: OrtModule = {
    Tensor,
    InferenceSession: {
      async create(model, options) {
        created = { model, options };
        return {
          inputNames: ["input", "state", "sr"],
          outputNames: ["output", "stateN"],
          async run(feed) {
            feeds.push(feed);
            const input = feed.input.data as Float32Array;
            // Score only the new frame, not the 64 context samples carried over from the last one.
            const loud = input.subarray(64).some((s) => Math.abs(s) > 0.1);
            const state = new Float32Array(256).fill(feeds.length);
            return { output: new Tensor("float32", Float32Array.from([loud ? 0.9 : 0.02]), [1, 1]), stateN: new Tensor("float32", state, [2, 1, 128]) };
          },
        };
      },
    },
  };
  return { ort, feeds, created: () => created };
}

describe("device.silero", () => {
  test("feeds Silero v5 the 64-sample context, its state and the sample rate", async () => {
    const { ort, feeds, created } = fakeOrt();
    const provider = device.silero({ load: async () => ort, model: new Uint8Array([1, 2, 3]) });
    assert.equal(provider.placement, "server");
    const model = await provider.vad!({ signal: new AbortController().signal });
    assert.equal(model.frameSize, 512);
    const first = new Float32Array(512).fill(0.5);
    const second = new Float32Array(512).fill(0.01);
    assert.equal(await model.process(first), Math.fround(0.9));
    assert.equal(await model.process(second), Math.fround(0.02));

    assert.deepEqual(created()?.options, { executionProviders: ["cpu"], intraOpNumThreads: 1 });
    assert.deepEqual(feeds[0].input.dims, [1, 576]);
    assert.deepEqual(feeds[0].state.dims, [2, 1, 128]);
    assert.deepEqual(feeds[0].sr.dims, []);
    assert.deepEqual([...(feeds[0].sr.data as BigInt64Array)], [16000n]);
    // First call: zero context. Second call: the last 64 samples of the first frame, then the new frame.
    assert.ok((feeds[0].input.data as Float32Array).subarray(0, 64).every((s) => s === 0));
    assert.ok((feeds[1].input.data as Float32Array).subarray(0, 64).every((s) => s === 0.5));
    assert.ok((feeds[1].state.data as Float32Array).every((s) => s === 1), "state from the previous output");

    model.reset();
    await model.process(second);
    assert.ok((feeds[2].state.data as Float32Array).every((s) => s === 0), "reset clears the state");
  });

  test("clears the model's memory after a second of silence, but not while someone talks", async () => {
    const { ort, feeds } = fakeOrt();
    const model = await device.silero({ load: async () => ort, model: new Uint8Array(1) }).vad!({ signal: new AbortController().signal });
    const cleared = () => feeds.map((feed, i) => ((feed.state.data as Float32Array).every((s) => s === 0) ? i : -1)).filter((i) => i >= 0);
    const speech = new Float32Array(512).fill(0.5);
    const quiet = new Float32Array(512).fill(0.01);
    for (let i = 0; i < 40; i++) await model.process(speech);
    assert.deepEqual(cleared(), [0], "only the first frame starts from nothing");
    for (let i = 0; i < 70; i++) await model.process(quiet);
    assert.deepEqual(cleared(), [0, 71, 102], "31 frames are one second");
  });

  test("drives turn detection in a session", async () => {
    const { ort } = fakeOrt();
    await using session = await createSession({ vad: device.silero({ load: async () => ort, model: new Uint8Array(1) }), stt: mock() });
    async function* audio() {
      yield mock.audio("hello from silero");
      yield new Uint8Array(32000);
    }
    const finals: string[] = [];
    for await (const event of session.listen(audio())) if (event.type === "final") finals.push(event.text);
    assert.deepEqual(finals, ["hello from silero"]);
  });
});

describe("device.whisper and device.moonshine", () => {
  test("load a Transformers.js pipeline once and transcribe 16 kHz float audio", async () => {
    const created: unknown[] = [];
    const inputs: { length: number; options: unknown }[] = [];
    const transformers: TransformersModule = {
      async pipeline(task, model, options) {
        created.push({ task, model, device: options?.device });
        return Object.assign(
          async (audio: Float32Array, opts?: Record<string, unknown>) => {
            inputs.push({ length: audio.length, options: opts });
            return { text: " hello there " };
          },
          {},
        );
      },
    };
    await using session = await createSession(device.whisper({ load: async () => transformers }), { language: "fr" });
    assert.equal((await session.transcribe(pcmToBytes(tone(500)))).text, "hello there");
    await session.transcribe(pcmToBytes(tone(250)));
    assert.deepEqual(created, [{ task: "automatic-speech-recognition", model: "onnx-community/whisper-base", device: "cpu" }]);
    assert.deepEqual(inputs.map((i) => i.length), [8000, 4000]);
    assert.deepEqual(inputs[0].options, { language: "fr", task: "transcribe" });
  });

  test("audio longer than the model's window is transcribed in pieces, cut at pauses", async () => {
    const lengths: number[] = [];
    const load = async () =>
      ({ pipeline: async () => async (audio: Float32Array) => (lengths.push(audio.length / 16000), { text: ` part ${lengths.length} ` }) }) as unknown as TransformersModule;
    await using session = await createSession(device.whisper({ load }));
    // 70 s of sound with short pauses at 20 s and 45 s.
    const audio = tone(70_000);
    audio.fill(0, 20 * 16000, 20.4 * 16000);
    audio.fill(0, 45 * 16000, 45.4 * 16000);
    assert.equal((await session.transcribe(audio)).text, "part 1 part 2 part 3");
    assert.ok(Math.abs(lengths[0] - 20.2) < 0.2 && Math.abs(lengths[0] + lengths[1] - 45.2) < 0.2, `cut at ${lengths}`);
    assert.equal(lengths.reduce((a, b) => a + b), 70, "nothing is dropped");
    assert.ok(Math.max(...lengths) <= 28);
  });

  test("moonshine is English only, and the language option is checked", async () => {
    await assert.rejects(createSession(device.moonshine(), { language: "de" }), { code: "unsupported" });
  });
});

describe("device.kokoro", () => {
  test("generates 24 kHz audio that the session resamples, with the chosen voice", async () => {
    const calls: unknown[] = [];
    const kokoro: KokoroModule = {
      KokoroTTS: {
        async from_pretrained(model, options) {
          calls.push({ model, options });
          return {
            async generate(text, opts) {
              calls.push({ text, opts });
              return { audio: new Float32Array(24000).fill(0.1), sampling_rate: 24000 };
            },
          };
        },
      },
    };
    await using session = await createSession(device.kokoro({ load: async () => kokoro }), { voice: "bf_emma" });
    const result = await session.speak("Good morning.");
    assert.equal(result.sampleRate, 16000);
    assert.ok(Math.abs(result.durationMs - 1000) <= 2, `duration ${result.durationMs}`);
    assert.deepEqual(calls[0], { model: "onnx-community/Kokoro-82M-v1.0-ONNX", options: { dtype: "q8", device: "cpu" } });
    assert.deepEqual(calls[1], { text: "Good morning.", opts: { voice: "bf_emma", speed: 1 } });
  });

  test("passes the conformance suite with a stub engine", async () => {
    const kokoro: KokoroModule = {
      KokoroTTS: {
        async from_pretrained() {
          return {
            async generate(text) {
              return { audio: new Float32Array(text.length * 1200), sampling_rate: 24000 };
            },
          };
        },
      },
    };
    const report = await conformance(device.kokoro({ load: async () => kokoro }));
    assert.equal(report.ok, true);
  });
});

describe("device.probe", () => {
  test("reports the runtime and what it can run", async () => {
    const report = await device.probe();
    assert.equal(report.runtime, typeof (globalThis as { Bun?: unknown }).Bun !== "undefined" ? "bun" : "node");
    assert.equal(report.wasm, true);
    assert.equal(report.webgpu, false);
  });
});
