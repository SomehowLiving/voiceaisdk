import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pcmToBytes } from "../src/audio/pcm.ts";
import { encodeWav } from "../src/audio/wav.ts";
import { createSession, listVoices } from "../src/index.ts";
import { conformance } from "../src/provider/testing.ts";
import { assemblyai } from "../src/providers/assemblyai.ts";
import { cartesia } from "../src/providers/cartesia.ts";
import type { CloudOptions } from "../src/providers/cloud.ts";
import { elevenlabs } from "../src/providers/elevenlabs.ts";
import { groq, splitText } from "../src/providers/groq.ts";
import { openai } from "../src/providers/openai.ts";
import type { Provider, TranscriptEvent } from "../src/types.ts";
import { FakeSocket, silence, tone, until } from "./helpers.ts";

type Call = { url: string; init: RequestInit };
type Make = (options: CloudOptions) => Provider;

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    init.signal?.throwIfAborted();
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return {
    fn,
    calls,
    json: () => JSON.parse(String(calls.at(-1)!.init.body)) as Record<string, unknown>,
    form: () => calls.at(-1)!.init.body as FormData,
    headers: () => calls.at(-1)!.init.headers as Record<string, string>,
  };
}

/** Opens `listen` on a fake socket and collects what comes out. */
function listening(make: Make, audio: AsyncIterable<Int16Array>, { language, sampleRate = 16000, ...options }: CloudOptions & { language?: string; sampleRate?: number } = {}) {
  const opened: { url: URL; headers: Record<string, string>; socket: FakeSocket }[] = [];
  class Socket extends FakeSocket {
    constructor(url: string, init: { headers: Record<string, string> }) {
      super();
      opened.push({ url: new URL(url), headers: init.headers, socket: this });
    }
  }
  const events: TranscriptEvent[] = [];
  const controller = new AbortController();
  const done = (async () => {
    const provider = make({ apiKey: "k", WebSocket: Socket, ...options });
    for await (const event of provider.listen!(audio, { signal: controller.signal, sampleRate, encoding: "pcm16", language })) events.push(event);
  })();
  done.catch(() => {});
  return { opened, events, done, controller, send: (message: object) => opened[0].socket.receive(JSON.stringify(message)) };
}

async function* once(...chunks: Int16Array[]) {
  yield* chunks;
}
async function* never(): AsyncGenerator<Int16Array> {
  await new Promise(() => {});
}

const speech = () => new Response(new Uint8Array(32000));
/** What each provider needs from the generic checks: its key's variable, and how its service says "go ahead". */
const LIVE: [string, Make, string, object][] = [
  ["elevenlabs", elevenlabs, "ELEVENLABS_API_KEY", { message_type: "session_started" }],
  ["cartesia", cartesia, "CARTESIA_API_KEY", { type: "connected" }],
  ["assemblyai", assemblyai, "ASSEMBLYAI_API_KEY", { type: "Begin" }],
  ["openai", openai, "OPENAI_API_KEY", { type: "session.updated" }],
];

for (const [name, make, variable, ready] of [...LIVE, ["groq", groq, "GROQ_API_KEY", undefined] as const]) {
  describe(`${name}: what every cloud provider must do`, () => {
    test("reports itself unavailable without a key", () => {
      const saved = process.env[variable];
      delete process.env[variable];
      try {
        assert.match(String(make({}).available?.()), new RegExp(variable));
        assert.equal(make({ apiKey: "k" }).available?.(), true);
      } finally {
        if (saved !== undefined) process.env[variable] = saved;
      }
    });

    test("a rejected key is an auth error, a silent service a timeout, and a dropped connection is retried", async () => {
      const audio = pcmToBytes(tone(200));
      await using bad = await createSession({ stt: make({ apiKey: "k", fetch: fakeFetch(() => new Response("no", { status: 401 })).fn }) });
      await assert.rejects(bad.transcribe(audio), { code: "auth", provider: name });
      await using stuck = await createSession({ stt: make({ apiKey: "k", timeoutMs: 20, fetch: fakeFetch(() => new Promise<Response>(() => {})).fn }) });
      await assert.rejects(stuck.transcribe(audio), { code: "timeout", provider: name });
      let tries = 0;
      const flaky = fakeFetch(() => {
        if (++tries === 1) throw new TypeError("fetch failed");
        return Response.json({ text: " hello " });
      });
      await using retried = await createSession({ stt: make({ apiKey: "k", fetch: flaky.fn }) });
      assert.equal((await retried.transcribe(audio)).text, "hello");
      assert.equal(tries, 2);
    });

    test("passes the conformance checks against a fake service", async () => {
      const { fn } = fakeFetch(({ url }) => {
        if (/voices/.test(url)) return Response.json({ voices: [{ voice_id: "v", name: "V" }], data: [{ id: "v", name: "V", language: "en" }] });
        if (/transcri|stt|speech-to-text/.test(url)) return Response.json({ text: "" });
        return name === "groq" ? new Response(encodeWav(tone(1000, 24000), 24000) as BodyInit) : speech();
      });
      const report = await conformance(make({ apiKey: "k", fetch: fn }), { skip: ["listen yields well-formed events and ends with the input"] });
      assert.equal(report.ok, true);
    });

    if (!ready) return;

    test("listen waits for the service, keeps its key out of the URL, and closes when stopped", async () => {
      const { opened, done, send, controller } = listening(make, once(tone(250)));
      await until(() => opened.length === 1);
      const { url, headers, socket } = opened[0];
      assert.ok(Object.values(headers).some((value) => /\bk$/.test(value)));
      assert.ok(![...url.searchParams.values()].includes("k"));
      socket.dispatch("open");
      const before = socket.sent.length;
      send(ready);
      await until(() => socket.sent.length > before);
      controller.abort();
      await done;
      assert.equal(socket.closedWith, 1000);
    });

    test("a stream that never starts, stops answering or drops is reported, so a backup can take over", async () => {
      await assert.rejects(listening(make, once(tone(200)), { timeoutMs: 20 }).done, { code: "timeout", provider: name });
      const stalled = listening(make, once(tone(200)), { timeoutMs: 20 });
      await until(() => stalled.opened.length === 1);
      stalled.send(ready);
      await assert.rejects(stalled.done, { code: "timeout" });
      const dropped = listening(make, never());
      await until(() => dropped.opened.length === 1);
      dropped.send(ready);
      dropped.opened[0].socket.close(1006);
      await assert.rejects(dropped.done, { code: "network" });
    });
  });
}

describe("elevenlabs()", () => {
  test("transcribe leaves out the spaces ElevenLabs lists between words", async () => {
    const { fn, form, headers } = fakeFetch(() =>
      Response.json({
        text: "Two pizzas.",
        language_code: "eng",
        words: [
          { text: "Two", start: 0.1, end: 0.3, type: "word", logprob: 0 },
          { text: " ", start: 0.3, end: 0.4, type: "spacing" },
          { text: "pizzas.", start: 0.4, end: 0.9, type: "word" },
        ],
      }),
    );
    await using session = await createSession(elevenlabs({ apiKey: "secret", fetch: fn, keyterms: ["Margherita"] }), { language: "en-GB" });
    const { words } = await session.transcribe(pcmToBytes(tone(500)));
    assert.deepEqual(words, [
      { text: "Two", startMs: 100, endMs: 300, confidence: 1 },
      { text: "pizzas.", startMs: 400, endMs: 900 },
    ]);
    assert.equal(headers()["xi-api-key"], "secret");
    assert.deepEqual([form().get("model_id"), form().get("language_code"), form().get("keyterms")], ["scribe_v3", "en", "Margherita"]);
  });

  test("speak sends the voice, language and speed, and refuses speeds ElevenLabs does not have", async () => {
    const { fn, calls, json } = fakeFetch(speech);
    await using session = await createSession(elevenlabs({ apiKey: "k", fetch: fn }), { language: "hi", sampleRate: 16000 });
    await session.speak("नमस्ते", { speed: 1.1 });
    assert.match(calls[0].url, /\/v1\/text-to-speech\/OZ0L6eISlOejga3XjDFt\/stream\?output_format=pcm_16000$/);
    assert.deepEqual(json(), { text: "नमस्ते", model_id: "eleven_v4_turbo", language_code: "hi", voice_settings: { speed: 1.1 } });
    await assert.rejects(session.speak("नमस्ते", { speed: 2 }).then((r) => r), { code: "unsupported" });
  });

  test("listen keeps every sentence that arrives after the audio ended", async () => {
    const { opened, events, done, send } = listening(elevenlabs, once(tone(3000)));
    await until(() => opened.length === 1);
    send({ message_type: "session_started" });
    const { socket } = opened[0];
    await until(() => socket.json().some((m) => m.commit === true));
    const final = (text: string, start: number) => send({ message_type: "committed_transcript_with_timestamps", text, words: text ? [{ text, start, end: start + 1, type: "word" }] : null });
    send({ message_type: "partial_transcript", text: "One" });
    final("One.", 0);
    send({ message_type: "partial_transcript", text: "Two" });
    final("Two.", 1.5);
    final("", 0);
    await done;
    assert.deepEqual(events.map((e) => `${e.type} ${e.text}`), ["partial One", "final One.", "partial Two", "final Two."]);
    assert.deepEqual([events[3].startMs, events[3].endMs], [1500, 2500]);
  });

  test("an exhausted quota is reported as such", async () => {
    const { opened, done, send } = listening(elevenlabs, never());
    await until(() => opened.length === 1);
    send({ message_type: "quota_exceeded", error: "No credits left" });
    await assert.rejects(done, { code: "rate_limited", message: /No credits left/ });
  });
});

describe("cartesia()", () => {
  test("listen picks the model by language, and ends when Cartesia closes the stream", async () => {
    const hindi = listening(cartesia, once(tone(250)), { language: "hi-IN" });
    await until(() => hindi.opened.length === 1);
    assert.equal(hindi.opened[0].url.searchParams.get("model"), "ink-2");
    assert.equal(hindi.opened[0].url.searchParams.get("language_hint"), null, "Ink 2 refuses hints");
    hindi.send({ type: "connected" });
    await until(() => hindi.opened[0].socket.json().some((m) => m.type === "close"));
    hindi.send({ type: "turn.start" });
    hindi.send({ type: "turn.update", transcript: "नम" });
    hindi.send({ type: "turn.end", transcript: "नमस्ते।" });
    hindi.send({ type: "turn.end", transcript: "" });
    hindi.opened[0].socket.close(1000);
    await hindi.done;
    assert.deepEqual(hindi.events.map((e) => `${e.type} ${e.text}`), ["partial नम", "final नमस्ते।"]);

    const german = listening(cartesia, never(), { language: "de" });
    await until(() => german.opened.length === 1);
    assert.deepEqual([german.opened[0].url.searchParams.get("model"), german.opened[0].url.searchParams.get("language_hint")], ["ink-preview", "de"]);
    german.controller.abort();
    await german.done;
  });

  test("a clip in one of several languages goes to the live model, because the other one translates", async () => {
    const opened: FakeSocket[] = [];
    class Socket extends FakeSocket {
      constructor() {
        super();
        opened.push(this);
      }
    }
    const { fn, calls } = fakeFetch(() => Response.json({ text: "Hello" }));
    const provider = cartesia({ apiKey: "k", fetch: fn, WebSocket: Socket });
    const ctx = { signal: new AbortController().signal, sampleRate: 16000, encoding: "pcm16", language: "hi" } as const;
    const heard = provider.transcribe!(tone(250), { ...ctx, languages: ["hi", "en"] });
    await until(() => opened.length === 1);
    const send = (message: object) => opened[0].receive(JSON.stringify(message));
    send({ type: "connected" });
    await until(() => opened[0].json().some((m) => m.type === "close"));
    send({ type: "turn.end", transcript: "नमस्ते।" });
    send({ type: "turn.end", transcript: "How are you?" });
    opened[0].close(1000);
    assert.equal((await heard).text, "नमस्ते। How are you?");
    assert.equal(calls.length, 0);
    assert.equal((await provider.transcribe!(tone(250), ctx)).text, "Hello");
  });

  test("a refused connection is explained by asking whether the key works", async () => {
    const { fn, calls } = fakeFetch(() => new Response("no", { status: 401 }));
    const { opened, done } = listening(cartesia, never(), { fetch: fn });
    await until(() => opened.length === 1);
    opened[0].socket.dispatch("error");
    opened[0].socket.close(1006);
    await assert.rejects(done, { code: "auth", provider: "cartesia" });
    assert.equal(calls.length, 1);
  });

  test("speak uses a voice made for the language", async () => {
    const { fn, json } = fakeFetch(speech);
    const provider = cartesia({ apiKey: "k", fetch: fn });
    await using hindi = await createSession(provider, { language: "hi", sampleRate: 16000 });
    await hindi.speak("नमस्ते");
    assert.deepEqual(json(), {
      model_id: "sonic-3.6",
      transcript: "नमस्ते",
      voice: "ce45ddca-5f4b-4047-ada3-3fce2bc78acd",
      language: "hi",
      output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: 16000 },
    });
    await using cantonese = await createSession(provider, { language: "yue" });
    await assert.rejects(cantonese.speak("你好").then((r) => r), { code: "unsupported" });
    await assert.rejects(createSession(provider, { language: "cy" }), { code: "unsupported" });
  });

  test("listVoices follows the pages", async () => {
    const { fn } = fakeFetch(({ url }) =>
      url.includes("starting_after=a")
        ? Response.json({ data: [{ id: "b", name: "B", language: "hi", gender: "masculine" }], has_more: false })
        : Response.json({ data: [{ id: "a", name: "A", language: "en", gender: "feminine" }], has_more: true }),
    );
    assert.deepEqual(await listVoices(cartesia({ apiKey: "k", fetch: fn })), [
      { id: "a", name: "A", language: "en", gender: "female" },
      { id: "b", name: "B", language: "hi", gender: "male" },
    ]);
  });
});

describe("assemblyai()", () => {
  test("transcribe sends its settings before the audio", async () => {
    const { fn, calls, form, headers } = fakeFetch(() => Response.json({ text: "Two pizzas", words: [{ text: "Two", start: 100, end: 300, confidence: 0.9 }, { text: "pizzas", confidence: 0.8 }] }));
    await using session = await createSession(assemblyai({ apiKey: "k", fetch: fn, region: "eu", keyterms: ["Margherita"] }), { language: "en" });
    const { words } = await session.transcribe(pcmToBytes(tone(500)));
    assert.equal(calls[0].url, "https://sync.eu.assemblyai.com/v1/transcribe");
    assert.equal(headers()["X-AAI-Model"], "universal-3-6-pro");
    assert.deepEqual([...form().keys()], ["config", "audio"]);
    assert.deepEqual(JSON.parse(await (form().get("config") as Blob).text()), { timestamps: true, language_codes: "en", keyterms_prompt: ["Margherita"] });
    assert.deepEqual(words[1], { text: "pizzas", startMs: 300, endMs: 300, confidence: 0.8 });
  });

  test("listen ends at Termination, not at the first turn after the audio", async () => {
    const { opened, events, done, send } = listening(assemblyai, once(tone(250)), { language: "hi" });
    await until(() => opened.length === 1);
    assert.equal(opened[0].url.searchParams.get("language_codes"), '["hi"]');
    send({ type: "Begin" });
    await until(() => opened[0].socket.json().some((m) => m.type === "Terminate"));
    assert.deepEqual(opened[0].socket.binary().map((b) => b.length), [3200, 3200, 3200], "the last frame is filled up");
    const turn = (text: string, start: number, end_of_turn: boolean) => send({ type: "Turn", transcript: text, end_of_turn, words: [{ text, start, end: start + 100, confidence: 1 }] });
    turn("One", 0, false);
    turn("One.", 0, true);
    turn("Two.", 200, true);
    send({ type: "Termination" });
    await done;
    assert.deepEqual(events.map((e) => `${e.type} ${e.text} ${e.startMs}-${e.endMs}`), ["partial One 0-100", "final One. 0-100", "final Two. 200-300"]);
    assert.equal(opened[0].socket.closedWith, 1000);
  });

  test("listen asks to follow the main speaker only when told to", async () => {
    for (const voiceFocus of [undefined, "far-field"] as const) {
      const { opened, done, send } = listening((options) => assemblyai({ ...options, voiceFocus, voiceFocusThreshold: 0.9 }), once(tone(100)), { language: "en" });
      await until(() => opened.length === 1);
      assert.equal(opened[0].url.searchParams.get("voice_focus"), voiceFocus ?? null);
      assert.equal(opened[0].url.searchParams.get("voice_focus_threshold"), voiceFocus ? "0.9" : null);
      send({ type: "Begin" });
      send({ type: "Termination" });
      await done;
    }
  });

  test("speak names the language, and refuses the ones it only understands", async () => {
    const { fn, json } = fakeFetch(speech);
    const provider = assemblyai({ apiKey: "k", fetch: fn });
    await using hindi = await createSession(provider, { language: "hi-IN", sampleRate: 16000 });
    await hindi.speak("नमस्ते");
    assert.deepEqual(json(), { text: "नमस्ते", language: "hindi", sample_rate: 16000, encoding: "pcm_s16le" });
    await using marathi = await createSession(provider, { language: "mr" });
    await assert.rejects(marathi.speak("नमस्कार").then((r) => r), { code: "unsupported", message: /cannot speak/ });
  });
});

describe("openai()", () => {
  test("listen commits at pauses and passes turns on in order", async () => {
    const audio = once(tone(600, 24000), silence(900, 24000), tone(600, 24000));
    const { opened, events, done, send } = listening(openai, audio, { language: "en-US", sampleRate: 24000 });
    await until(() => opened.length === 1);
    const { socket } = opened[0];
    socket.dispatch("open");
    const { session } = socket.json()[0] as { session: { audio: { input: { transcription: object; turn_detection: null } } } };
    assert.deepEqual(session.audio.input.transcription, { model: "gpt-live-transcribe", languages: ["en"] });
    send({ type: "session.updated" });
    const commits = () => socket.json().filter((m) => m.type === "input_audio_buffer.commit").length;
    await until(() => commits() === 2);
    send({ type: "input_audio_buffer.committed", item_id: "a" });
    send({ type: "input_audio_buffer.committed", item_id: "b" });
    const transcription = "conversation.item.input_audio_transcription";
    send({ type: `${transcription}.delta`, item_id: "a", delta: "Hel" });
    send({ type: `${transcription}.completed`, item_id: "b", transcript: "Goodbye." });
    send({ type: `${transcription}.completed`, item_id: "a", transcript: "Hello." });
    await done;
    assert.deepEqual(events.map((e) => `${e.type} ${e.text}`), ["partial Hel", "final Hello.", "final Goodbye."]);
    assert.equal(events[2].endMs, 2100);
    assert.ok(events[2].startMs >= 1000 && events[2].startMs === events[1].endMs);
  });

  test("an account without credits is reported as such", async () => {
    const { opened, done, send } = listening(openai, never());
    await until(() => opened.length === 1);
    send({ type: "error", error: { type: "insufficient_quota", code: "credit_balance_exhausted", message: "You have no credits remaining." } });
    await assert.rejects(done, { code: "rate_limited", message: /no credits/ });
  });

  test("cannot be used to speak", async () => {
    await using session = await createSession({ stt: openai({ apiKey: "k" }) });
    await assert.rejects(async () => session.speak("Hello."), { code: "unsupported" });
  });
});

describe("groq()", () => {
  test("transcribe maps words and keeps the language code", async () => {
    const { fn, form } = fakeFetch(() => Response.json({ text: " Two pizzas.", language: "English", words: [{ word: "Two", start: 0.1, end: 0.3 }] }));
    await using session = await createSession({ stt: groq({ apiKey: "k", fetch: fn }) }, { language: "en-US" });
    const result = await session.transcribe(pcmToBytes(tone(500)));
    assert.deepEqual([result.text, result.language, result.words], ["Two pizzas.", "en-US", [{ text: "Two", startMs: 100, endMs: 300 }]]);
    assert.deepEqual([form().get("model"), form().get("language")], ["whisper-large-v3-turbo", "en"]);
  });

  test("long text is spoken in parts of 200 characters", async () => {
    const { fn, calls, json } = fakeFetch(() => new Response(encodeWav(tone(500, 24000), 24000) as BodyInit));
    await using session = await createSession({ tts: groq({ apiKey: "k", fetch: fn }) }, { language: "ar" });
    const { durationMs } = await session.speak("word ".repeat(70).trim());
    const inputs = calls.map((call) => JSON.parse(String(call.init.body)).input as string);
    assert.ok(inputs.length >= 2 && inputs.every((input) => input.length <= 200));
    assert.equal(inputs.join(" "), "word ".repeat(70).trim());
    assert.ok(durationMs >= 500 * inputs.length - 100);
    assert.deepEqual([json().model, json().voice], ["canopylabs/orpheus-arabic-saudi", "noura"]);
    const parts = splitText(`${"a".repeat(90)}. ${"b".repeat(90)} ${"c".repeat(90)}`, 200);
    assert.deepEqual(parts.map((p) => p[0]), ["a", "b"]);
    assert.ok(parts.every((p) => p.length <= 200));
    assert.equal(splitText("x".repeat(450), 200).join(""), "x".repeat(450));
  });

  test("refuses languages without a voice", async () => {
    await using session = await createSession({ tts: groq({ apiKey: "k" }) }, { language: "hi" });
    await assert.rejects(session.speak("नमस्ते").then((r) => r), { code: "unsupported" });
  });
});
