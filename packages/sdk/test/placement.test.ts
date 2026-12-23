import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { device } from "../src/device/index.ts";
import { createSession, memoryTransport, type PlacementEvent } from "../src/index.ts";
import { mock } from "../src/providers/mock.ts";
import { broken, until } from "./helpers.ts";

describe("placement and fallback", () => {
  test("the first available candidate runs; unavailable ones are skipped with a reason", async () => {
    await using session = await createSession({
      stt: [mock({ name: "on-device", available: "no WebGPU adapter" }), mock({ name: "cloud", placement: "cloud" })],
    });
    assert.deepEqual(session.placement.stt, {
      provider: "cloud",
      placement: "cloud",
      candidates: ["on-device", "cloud"],
      skipped: [{ provider: "on-device", reason: "no WebGPU adapter" }],
    });
  });

  test("createSession fails when no candidate can run, listing why", async () => {
    await assert.rejects(
      createSession({ stt: [mock({ name: "a", available: "offline" }), mock({ name: "b", available: "no key" })] }),
      (error: Error & { code?: string }) => error.code === "unsupported" && /a \(offline\), b \(no key\)/.test(error.message),
    );
  });

  test("a failing provider hands the stage to the next one and reports it", async () => {
    await using session = await createSession({ stt: [broken("cloud-stt"), mock({ name: "local" })] });
    const events: PlacementEvent[] = [];
    session.on("placement", (e) => events.push(e));
    const result = await session.transcribe(mock.audio("still works"));
    assert.equal(result.text, "still works");
    assert.equal(result.provider, "local");
    assert.equal(events.length, 1);
    assert.equal(events[0].reason, "fallback");
    assert.equal(events[0].from, "cloud-stt");
    assert.equal(events[0].provider, "local");
    assert.equal(events[0].error?.code, "network");
    // The stage stays on the fallback for later calls.
    assert.equal(session.placement.stt?.provider, "local");
  });

  test("speech falls back before any audio is produced", async () => {
    await using session = await createSession({ tts: [broken("cloud-tts", "rate_limited"), mock({ name: "local" })] });
    const result = await session.speak("Hello there.");
    assert.equal(result.ok, true);
    assert.ok(result.audio.length > 0);
    assert.equal(session.placement.tts?.provider, "local");
  });

  test("when every candidate fails, the first error is thrown", async () => {
    await using session = await createSession({ stt: [broken("a", "auth"), broken("b", "network")] });
    await assert.rejects(session.transcribe(mock.audio("x")), { code: "auth", provider: "a" });
  });

  test("an abort is not treated as a provider failure", async () => {
    await using session = await createSession({ stt: [mock({ name: "slow", latencyMs: 200 }), mock({ name: "other" })] });
    const controller = new AbortController();
    const pending = session.transcribe(mock.audio("x"), { signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(session.placement.stt?.provider, "slow");
  });

  test("a device model that cannot load falls back to the cloud mid-conversation", async () => {
    const whisper = device.whisper({
      load: () => Promise.reject(new Error("Cannot find package '@huggingface/transformers'")),
    });
    await using session = await createSession({ stt: [whisper, mock({ name: "cloud", placement: "cloud" })], tts: mock() });
    assert.equal(session.placement.stt?.provider, "whisper");
    const events: PlacementEvent[] = [];
    session.on("placement", (e) => events.push(e));
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const done = session.converse((text) => `ok: ${text}`);
    caller.send(mock.samples("hello"));
    caller.silence(900);
    await until(() => session.history.length === 2, 3000, "reply");
    caller.hangup();
    await done;
    assert.equal(session.history[0].text, "hello");
    assert.equal(events[0]?.from, "whisper");
    assert.equal(events[0]?.error?.code, "unsupported");
    assert.match(events[0]?.error?.message ?? "", /Install @huggingface\/transformers/);
  });

  test("a VAD fallback list ends in the energy detector", async () => {
    const silero = device.silero({ load: () => Promise.reject(new Error("not installed")) });
    await using session = await createSession({ vad: [silero, device.energy()], stt: mock(), tts: mock() });
    const events: PlacementEvent[] = [];
    session.on("placement", (e) => events.push(e));
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const done = session.converse(() => "hi");
    caller.send(mock.samples("anyone there"));
    caller.silence(900);
    await until(() => session.history.length === 2, 3000, "reply");
    caller.hangup();
    await done;
    assert.equal(events.find((e) => e.stage === "vad")?.provider, "energy");
  });
});
