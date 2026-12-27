import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { auto, createSession } from "../src/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { mock } from "../src/providers/mock.ts";

const names = (list: { name: string }[]) => list.map(({ name }) => name);
const local = ["silero", "energy", "moonshine", "whisper", "kokoro"];

describe("auto", () => {
  test("only lists providers that know the language, and puts models on this machine last", () => {
    const english = auto().pipeline();
    assert.equal(names(english.stt)[0], "deepgram");
    assert.deepEqual(names(english.stt).slice(-2), ["moonshine", "whisper"]);
    assert.equal(names(english.tts).at(-1), "kokoro");
    assert.deepEqual(names(english.vad), ["silero", "energy"]);

    const hindi = auto().pipeline({ language: "hi-IN" });
    assert.equal(names(hindi.stt)[0], "sarvam");
    assert.deepEqual(names(hindi.tts).slice(0, 2), ["cartesia", "sarvam"]);
    assert.deepEqual(names(auto().pipeline({ language: ["hi", "en"] }).tts).slice(0, 2), ["cartesia", "sarvam"]);
    for (const language of ["ta", ["hi", "ta"]]) assert.equal(names(auto().pipeline({ language }).tts)[0], "sarvam");
    // Deepgram hears Hindi but cannot speak it, and neither can Kokoro.
    assert.ok(names(hindi.stt).includes("deepgram"));
    assert.ok(!names(hindi.tts).includes("deepgram"));
    assert.ok(!names(hindi.tts).includes("kokoro"));
    assert.ok(!names(hindi.stt).includes("moonshine"));
  });

  test('"private" never lists a cloud provider, not even your own', () => {
    const mine = createProvider({ name: "mine", placement: "cloud", transcribe: async () => ({ text: "" }) });
    const { vad, stt, tts } = auto({ prefer: "private", providers: [mine] }).pipeline();
    for (const name of names([...vad, ...stt, ...tts])) assert.ok(local.includes(name), name);
    assert.throws(() => auto({ prefer: "private" }).pipeline({ language: "hi" }), /no model for this machine that speaks "hi"/);
    assert.throws(() => auto({ prefer: "cheap" as never }), /cannot prefer "cheap"/);
  });

  test("your own providers come first and replace built-in ones of the same name", () => {
    const deepgram = createProvider({ name: "deepgram", transcribe: async () => ({ text: "mine" }) });
    const { stt, tts } = auto({ providers: [mock(), deepgram] }).pipeline();
    assert.deepEqual(names(stt).slice(0, 2), ["mock", "deepgram"]);
    assert.equal(stt[1], deepgram);
    assert.ok(!names(tts).includes("deepgram"));
  });

  test("a session says what it picked and why it skipped the rest", async () => {
    const off = createProvider({ name: "off", available: () => "set OFF_KEY", transcribe: async () => ({ text: "" }) });
    await using session = await createSession(auto({ providers: [off, mock()] }), { language: "en" });
    assert.equal(session.placement.stt?.provider, "mock");
    assert.deepEqual(session.placement.stt?.skipped, [{ provider: "off", reason: "set OFF_KEY" }]);
    assert.equal((await session.transcribe(mock.audio("it works"))).text, "it works");
  });

  test("refuses a voice, which only one provider would know", async () => {
    await assert.rejects(createSession(auto(), { voice: "thalia" }), /Set the voice on a provider/);
  });
});
