import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { device, type KokoroModule, type TransformersModule } from "../src/device/index.ts";
import { lazy, SerialQueue } from "../src/device/runtime.ts";
import { isolatedKokoro, isolatedPipeline } from "../src/device/worker-host.ts";
import { createSession } from "../src/index.ts";
import { silence, tick, tone } from "./helpers.ts";

// The fixtures are .js when the tests run compiled.
const ext = import.meta.url.endsWith(".ts") ? "ts" : "js";
const modules = {
  transformers: new URL(`./fixtures/fake-transformers.${ext}`, import.meta.url).href,
  kokoro: new URL(`./fixtures/fake-kokoro.${ext}`, import.meta.url).href,
};
const spec = { model: "m", device: "cpu", modules };

describe("models in their own process", () => {
  test("a model that computes without yielding does not freeze the session", async () => {
    const asr = await isolatedPipeline("whisper", { ...spec, cacheDir: "/models" });
    let longest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 5);
    const audio = new Float32Array(800);
    const result = await asr(audio, { language: "fr" });
    clearInterval(beat);
    assert.deepEqual(result, { text: "800 samples, fr, /models" });
    assert.equal(audio.length, 800, "the caller keeps its copy of the audio");
    assert.ok(longest < 150, `the main thread stalled for ${Math.round(longest)} ms`);
    await asr.dispose();
  });

  test("Kokoro returns audio, voices, progress and errors across processes", async () => {
    const progress: unknown[] = [];
    const tts = await isolatedKokoro("kokoro", spec, (p) => progress.push(p));
    assert.deepEqual(progress, [{ status: "ready" }]);
    assert.deepEqual(tts.voices, { af_heart: { name: "Heart" } });
    const { audio, sampling_rate } = await tts.generate("hello", { voice: "af_heart" });
    assert.deepEqual([audio.length, audio[0], sampling_rate], [5, 0.5, 24000]);
    await assert.rejects(tts.generate("bad", { voice: "af_heart" }), /cannot say it with af_heart/);
    assert.equal((await tts.generate("ok")).audio.length, 2, "still usable after an error");
    await tts.dispose();
  });

  test("load failures say what to do", async () => {
    await assert.rejects(isolatedPipeline("whisper", { ...spec, model: "missing-model" }), { code: "unsupported", message: /Could not load missing-model on cpu: 404/ });
    await assert.rejects(isolatedPipeline("whisper", { ...spec, modules: { transformers: "not-an-installed-package" } }), {
      code: "unsupported",
      message: /Install @huggingface\/transformers/,
    });
  });

  test("a model process that dies fails the call instead of hanging, and is marked dead", async () => {
    const asr = await isolatedPipeline("whisper", { ...spec, model: "crashes" });
    assert.equal(asr.alive(), true);
    await assert.rejects(asr(new Float32Array(10)), { code: "provider_error" });
    assert.equal(asr.alive(), false);
    await assert.rejects(asr(new Float32Array(10)), { code: "provider_error" });
  });

  test("lazy() replaces a dead value once, however many callers notice", async () => {
    let loads = 0;
    const get = lazy(async () => ({ id: ++loads, ok: true }), (value) => value.ok);
    const first = await get();
    first.ok = false;
    const again = await Promise.all([get(), get(), get()]);
    assert.deepEqual(again.map((v) => v.id), [2, 2, 2]);
    assert.equal(loads, 2);
  });

  test("work for a reply that was interrupted is dropped from the queue", async () => {
    const queue = new SerialQueue();
    const controller = new AbortController();
    const ran: string[] = [];
    const first = queue.run(async () => (await tick(20), ran.push("first")));
    const second = queue.run(async () => ran.push("second"), controller.signal);
    const third = queue.run(async () => ran.push("third"));
    controller.abort();
    await first;
    await assert.rejects(second, { name: "AbortError" });
    await third;
    assert.deepEqual(ran, ["first", "third"]);
  });

  test("options that would have no effect are refused", () => {
    const load = async () => ({}) as TransformersModule & KokoroModule;
    for (const make of [device.whisper, device.moonshine, device.kokoro]) {
      assert.throws(() => make({ worker: true, load }), { code: "unsupported" });
      assert.throws(() => make({ cacheDir: "/models", load }), { code: "unsupported" });
    }
    assert.throws(() => device.kokoro({ cacheDir: "/models", worker: false }), { code: "unsupported" });
  });
});

describe("silence", () => {
  test("Whisper is not asked to transcribe silence", async () => {
    let calls = 0;
    const load = async () => ({ pipeline: async () => async () => (calls++, { text: "you" }) }) as unknown as TransformersModule;
    await using session = await createSession(device.whisper({ load }));
    assert.equal((await session.transcribe(silence(3000))).reason, "no_speech");
    assert.equal(calls, 0);
    // One short word in a long quiet recording still counts.
    const quiet = silence(60_000);
    quiet.set(tone(200, 16000, 220, 300), 16000);
    assert.equal((await session.transcribe(quiet)).text, "you");
    assert.equal(calls, 1);
  });
});
