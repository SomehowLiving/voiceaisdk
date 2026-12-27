import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pcmToBytes } from "../src/audio/pcm.ts";
import { createSession } from "../src/index.ts";
import { sarvam, type SarvamOptions } from "../src/providers/sarvam.ts";
import type { TranscriptEvent } from "../src/types.ts";
import { FakeSocket, tone, until } from "./helpers.ts";

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { fn, calls, body: () => JSON.parse(String(calls.at(-1)!.init.body)) as Record<string, unknown> };
}

/** Opens `listen` on a fake socket and collects what comes out. */
function listening(audio: AsyncIterable<Int16Array>, language?: string, options: SarvamOptions = {}) {
  const opened: { url: URL; protocols: string[]; socket: FakeSocket }[] = [];
  class Socket extends FakeSocket {
    constructor(url: string, protocols?: string | string[]) {
      super();
      opened.push({ url: new URL(url), protocols: protocols as string[], socket: this });
    }
  }
  const events: TranscriptEvent[] = [];
  const controller = new AbortController();
  const done = (async () => {
    const provider = sarvam({ apiKey: "k", WebSocket: Socket, ...options });
    for await (const event of provider.listen!(audio, { signal: controller.signal, sampleRate: 16000, encoding: "pcm16", language })) events.push(event);
  })();
  done.catch(() => {});
  const send = (message: object) => opened[0].socket.receive(JSON.stringify(message));
  return { opened, events, done, send, controller };
}

async function* once(...chunks: Int16Array[]) {
  yield* chunks;
}
async function* never(signal?: AbortSignal): AsyncGenerator<Int16Array> {
  await new Promise((resolve) => signal?.addEventListener("abort", resolve, { once: true }));
}

describe("sarvam()", () => {
  test("reports itself unavailable without a key", () => {
    const saved = process.env.SARVAM_API_KEY;
    delete process.env.SARVAM_API_KEY;
    try {
      assert.equal(typeof sarvam().available?.(), "string");
      assert.equal(sarvam({ apiKey: "k" }).available?.(), true);
    } finally {
      if (saved !== undefined) process.env.SARVAM_API_KEY = saved;
    }
  });

  test("transcribe posts the clip with its language and maps words", async () => {
    const { fn, calls } = fakeFetch(() =>
      Response.json({
        transcript: "नमस्ते, आप",
        language_code: "hi-IN",
        words: [
          { text: "नमस्ते,", start: 0.045, end: 0.725 },
          { text: "आप", start: null, end: null },
        ],
      }),
    );
    await using session = await createSession(sarvam({ apiKey: "secret", fetch: fn, keyterms: ["Sarvam"] }), { language: "hi" });
    const result = await session.transcribe(pcmToBytes(tone(500)));
    assert.equal(result.text, "नमस्ते, आप");
    assert.deepEqual(result.words, [
      { text: "नमस्ते,", startMs: 45, endMs: 725 },
      { text: "आप", startMs: 725, endMs: 725 },
    ]);
    const form = calls[0].init.body as FormData;
    assert.equal(calls[0].url, "https://api.sarvam.ai/speech-to-text");
    assert.equal((calls[0].init.headers as Record<string, string>)["api-subscription-key"], "secret");
    assert.equal(form.get("language_code"), "hi-IN");
    assert.equal(form.get("model"), "saaras:v4");
    assert.equal(form.get("keyterms"), '["Sarvam"]');
  });

  test("audio over the 30 s limit is sent in pieces, with word times that keep counting", async () => {
    const { fn, calls } = fakeFetch(() => Response.json({ transcript: "हाँ", words: [{ text: "हाँ", start: 1, end: 2 }] }));
    await using session = await createSession(sarvam({ apiKey: "k", fetch: fn }));
    const result = await session.transcribe(pcmToBytes(tone(40_000)));
    assert.equal(calls.length, 2);
    assert.equal(result.text, "हाँ हाँ");
    assert.equal(result.words[0].startMs, 1000);
    assert.ok(result.words[1].startMs >= 15_000);
    assert.equal((calls[0].init.body as FormData).get("language_code"), "unknown");
  });

  test("speak asks for raw audio in a voice made for the language", async () => {
    const { fn, calls, body } = fakeFetch(() => new Response(new Uint8Array(4800)));
    const provider = sarvam({ apiKey: "k", fetch: fn });
    await using hindi = await createSession(provider, { language: "hi-IN", sampleRate: 16000 });
    await hindi.speak("नमस्ते", { speed: 1.2 });
    assert.equal(calls[0].url, "https://api.sarvam.ai/text-to-speech/stream");
    const { speaker, language_code, output_audio_codec, speech_sample_rate, pace } = body();
    assert.deepEqual([speaker, language_code, output_audio_codec, speech_sample_rate, pace], ["ishita_enhi_companion", "hi-IN", "linear16", 16000, 1.2]);
    await using odia = await createSession(provider, { language: "or" });
    await odia.speak("ନମସ୍କାର");
    assert.equal(body().language_code, "od-IN");
    // Without a language, the script decides.
    await using any = await createSession(provider);
    await any.speak("வணக்கம்");
    assert.equal(body().language_code, "ta-IN");
    await any.speak("Hello.", { voice: "dev_en_conversational" });
    assert.deepEqual([body().language_code, body().speaker], ["en-IN", "dev_en_conversational"]);
  });

  test("another voice model picks its own default voice", async () => {
    const { fn, body } = fakeFetch(() => new Response(new Uint8Array(4800)));
    await using session = await createSession(sarvam({ apiKey: "k", fetch: fn, voiceModel: "bulbul:v3" }), { language: "hi" });
    await session.speak("नमस्ते");
    assert.equal(body().model, "bulbul:v3");
    assert.equal("speaker" in body(), false);
  });

  test("refuses what it cannot do instead of ignoring it", async () => {
    const { fn, calls } = fakeFetch(() => new Response(new Uint8Array(4800)));
    const provider = sarvam({ apiKey: "k", fetch: fn });
    await assert.rejects(createSession(provider, { language: "fr" }), { code: "unsupported" });
    await using urdu = await createSession(provider, { language: "ur" });
    await assert.rejects(urdu.speak("سلام").then((r) => r), { code: "unsupported", provider: "sarvam" });
    await using hindi = await createSession(provider, { language: "hi" });
    await assert.rejects(hindi.speak("नमस्ते", { speed: 3 }).then((r) => r), { code: "unsupported" });
    assert.equal(calls.length, 0);
  });

  test("a rejected key is an auth error, and a silent service a timeout", async () => {
    const rejected = fakeFetch(() => new Response("{}", { status: 403 }));
    await using bad = await createSession(sarvam({ apiKey: "nope", fetch: rejected.fn }));
    await assert.rejects(bad.speak("Hello.").then((r) => r), { code: "auth", status: 403 });
    const silent = fakeFetch(() => new Promise<Response>(() => {}));
    await using stuck = await createSession(sarvam({ apiKey: "k", fetch: silent.fn, timeoutMs: 30 }));
    await assert.rejects(stuck.speak("Hello.").then((r) => r), { code: "timeout", provider: "sarvam" });
  });
});

describe("sarvam().listen", () => {
  test("waits for the session, streams small frames, and ends after the last words", async () => {
    const { opened, events, done, send } = listening(once(tone(500)), "or-IN");
    await until(() => opened.length === 1, 1000, "socket");
    const { url, protocols, socket } = opened[0];
    assert.equal(url.pathname, "/speech-to-text-realtime/ws");
    assert.equal(url.searchParams.get("language_code"), "or-IN");
    assert.deepEqual(protocols, ["api-subscription-key.k"]);
    assert.equal(socket.sent.length, 0, "nothing is sent before Sarvam accepts the session");
    send({ event: "session.begin" });
    await until(() => socket.json().some((m) => m.event === "end"), 1000, "end");
    assert.deepEqual(socket.binary().map((b) => b.length), [6400, 6400, 3200]);
    send({ event: "transcript.partial", text: "नम", speech_start_s: 0.03, speech_end_s: 0.4 });
    send({ event: "transcript.final", text: "नमस्ते", words: [{ text: "नमस्ते", start: 0.05, end: 0.7 }] });
    send({ event: "session.end" });
    await done;
    assert.deepEqual(events, [
      { type: "partial", text: "नम", startMs: 30, endMs: 400 },
      { type: "final", text: "नमस्ते", startMs: 50, endMs: 700, words: [{ text: "नमस्ते", startMs: 50, endMs: 700 }] },
    ]);
    assert.equal(socket.closedWith, 1000, "Sarvam leaves the closing to the client");
  });

  test("detects the language when none is set", async () => {
    const { opened, controller, done } = listening(never());
    await until(() => opened.length === 1, 1000, "socket");
    assert.equal(opened[0].url.searchParams.get("language_code"), "auto");
    controller.abort();
    await done;
    assert.equal(opened[0].socket.closedWith, 1000);
  });

  test("a key rejected after the connection opened is an auth error", async () => {
    const { opened, done, send } = listening(once(tone(100)), "hi");
    await until(() => opened.length === 1, 1000, "socket");
    opened[0].socket.dispatch("open");
    send({ event: "error", code: "invalid_subscription_key", message: "Invalid subscription key", is_fatal: true, status_code: 401 });
    await assert.rejects(done, { code: "auth", provider: "sarvam" });
    assert.equal(opened[0].socket.binary().length, 0);
  });

  test("a stream that never starts, stops answering or drops is reported, so a backup can take over", async () => {
    const quiet = listening(once(tone(100)), "hi", { timeoutMs: 30 });
    await assert.rejects(quiet.done, { code: "timeout" });

    const stalled = listening(once(tone(100)), "hi", { timeoutMs: 30 });
    await until(() => stalled.opened.length === 1, 1000, "socket");
    stalled.send({ event: "session.begin" });
    await assert.rejects(stalled.done, { code: "timeout" });

    const dropped = listening(never(), "hi");
    await until(() => dropped.opened.length === 1, 1000, "socket");
    dropped.send({ event: "session.begin" });
    dropped.opened[0].socket.close(1006);
    await assert.rejects(dropped.done, { code: "network" });
  });
});
