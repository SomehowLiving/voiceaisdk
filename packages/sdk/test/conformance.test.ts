import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { device, type TransformersModule } from "../src/device/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { ConformanceError, conformance, wordDistance } from "../src/provider/testing.ts";
import { mock } from "../src/providers/mock.ts";
import { deepgram } from "../src/providers/deepgram.ts";
import { sarvam } from "../src/providers/sarvam.ts";

describe("conformance()", () => {
  test("mock passes every check, including in-memory fixtures", async () => {
    const report = await conformance(mock(), {
      audio: [
        { audio: mock.audio("book a table for two"), text: "Book a table for two." },
        { audio: mock.audio("what time do you open"), text: "What time do you open?" },
      ],
    });
    assert.equal(report.ok, true);
    assert.equal(report.results.filter((r) => r.status === "failed").length, 0);
    assert.ok(report.results.some((r) => r.name.startsWith("transcribes fixture 2")));
  });

  test("a provider that breaks the contract gets a readable report", async () => {
    const bad = createProvider({
      name: "bad",
      capabilities: { voices: "yes" as unknown as boolean },
      async transcribe() {
        return { text: 42 as unknown as string };
      },
    });
    await assert.rejects(conformance(bad), (error: unknown) => {
      assert.ok(error instanceof ConformanceError);
      const failed = error.report.results.filter((r) => r.status === "failed").map((r) => r.name);
      assert.ok(failed.includes("declares a name, placement and boolean capabilities"));
      assert.ok(failed.includes("transcribe returns a string for silence"));
      assert.match(error.message, /capabilities\.voices must be a boolean/);
      return true;
    });
  });

  test("deepgram passes against a recorded-shape fake API", async () => {
    const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      const url = new URL(String(input));
      if (url.pathname === "/v1/listen") return Response.json({ results: { channels: [{ alternatives: [{ transcript: "", words: [] }] }] } });
      if (url.pathname === "/v1/speak") return new Response(new Uint8Array(16000 * 2));
      return Response.json({ tts: [{ name: "thalia", canonical_name: "aura-2-thalia-en", languages: ["en"] }] });
    }) as typeof fetch;
    const report = await conformance(deepgram({ apiKey: "test", fetch: fake }), {
      skip: ["listen yields well-formed events and ends with the input"],
    });
    assert.equal(report.ok, true);
  });

  test("sarvam passes against a recorded-shape fake API", async () => {
    const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return String(input).endsWith("/speech-to-text") ? Response.json({ transcript: "", words: [] }) : new Response(new Uint8Array(16000 * 2));
    }) as typeof fetch;
    const report = await conformance(sarvam({ apiKey: "test", fetch: fake }), {
      skip: ["listen yields well-formed events and ends with the input"],
    });
    assert.equal(report.ok, true);
  });

  test("a provider that only detects speech can pass", async () => {
    const report = await conformance(device.energy());
    assert.equal(report.ok, true);
    assert.equal(report.results.find((r) => r.name.startsWith("vad"))?.status, "passed");
  });

  test("a local speech model passes with a stub engine", async () => {
    const load = async () => ({ pipeline: async () => async () => ({ text: "hello" }) }) as unknown as TransformersModule;
    assert.equal((await conformance(device.whisper({ load }))).ok, true);
  });

  test("wordDistance ignores case and punctuation", () => {
    assert.equal(wordDistance("Book a table, for two!", "book a table for two"), 0);
    assert.equal(wordDistance("book a table for three", "book a table for two"), 0.2);
  });

  test("wordDistance tells Hindi words apart by their vowel signs", () => {
    assert.equal(wordDistance("नमस्ते, आप कैसे हैं?", "नमस्ते आप कैसे हैं"), 0);
    assert.equal(wordDistance("नमस्ते आप कैसा हैं", "नमस्ते आप कैसे हैं"), 0.25);
  });
});
