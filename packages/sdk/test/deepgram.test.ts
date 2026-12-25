import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pcmToBytes } from "../src/audio/pcm.ts";
import { decodeWav } from "../src/audio/wav.ts";
import { createSession } from "../src/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { deepgram, deepgramToken } from "../src/providers/deepgram.ts";
import type { PlacementEvent } from "../src/types.ts";
import { FakeSocket, tick, tone, until } from "./helpers.ts";

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { fn, calls };
}

describe("deepgram()", () => {
  test("reports itself unavailable without credentials", () => {
    const saved = process.env.DEEPGRAM_API_KEY;
    delete process.env.DEEPGRAM_API_KEY;
    try {
      assert.equal(typeof deepgram().available?.(), "string");
      assert.equal(deepgram({ apiKey: "k" }).available?.(), true);
    } finally {
      if (saved !== undefined) process.env.DEEPGRAM_API_KEY = saved;
    }
  });

  test("transcribe posts WAV with Token auth and maps words", async () => {
    const { fn, calls } = fakeFetch(() =>
      Response.json({
        results: {
          channels: [
            {
              alternatives: [
                {
                  transcript: "hello world",
                  words: [
                    { word: "hello", punctuated_word: "Hello", start: 0.1, end: 0.4, confidence: 0.98 },
                    { word: "world", punctuated_word: "world.", start: 0.5, end: 0.9, confidence: 0.95 },
                  ],
                },
              ],
            },
          ],
        },
      }),
    );
    await using session = await createSession(deepgram({ apiKey: "secret", fetch: fn, model: "nova-3" }), { language: "en" });
    const result = await session.transcribe(pcmToBytes(tone(500)));
    assert.equal(result.text, "hello world");
    assert.deepEqual(result.words[0], { text: "Hello", startMs: 100, endMs: 400, confidence: 0.98 });
    const url = new URL(calls[0].url);
    assert.equal(url.pathname, "/v1/listen");
    assert.equal(url.searchParams.get("model"), "nova-3");
    assert.equal(url.searchParams.get("language"), "en");
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Token secret");
    const sent = decodeWav(calls[0].init.body as Uint8Array);
    assert.equal(sent.sampleRate, 16000);
    assert.equal(sent.pcm.length, 8000);
  });

  test("HTTP errors map to VoiceError codes", async () => {
    const { fn } = fakeFetch(() => new Response("bad key", { status: 401 }));
    await using session = await createSession(deepgram({ apiKey: "nope", fetch: fn }));
    await assert.rejects(session.transcribe(pcmToBytes(tone(200))), { code: "auth", provider: "deepgram", status: 401 });
  });

  test("speak streams raw linear16 at the session rate, across odd chunk boundaries", async () => {
    const pcm = tone(100, 24000);
    const bytes = pcmToBytes(pcm);
    const { fn, calls } = fakeFetch(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(bytes.subarray(0, 101));
              controller.enqueue(bytes.subarray(101));
              controller.close();
            },
          }),
        ),
    );
    await using session = await createSession(deepgram({ apiKey: "k", fetch: fn }), { sampleRate: 24000 });
    const result = await session.speak("Hello.", { voice: "aura-2-orion-en" });
    assert.deepEqual(new Int16Array(result.audio.buffer, result.audio.byteOffset, result.audio.length / 2), pcm);
    const url = new URL(calls[0].url);
    assert.equal(url.pathname, "/v1/speak");
    assert.equal(url.searchParams.get("model"), "aura-2-orion-en");
    assert.equal(url.searchParams.get("sample_rate"), "24000");
    assert.equal(url.searchParams.get("container"), "none");
    assert.equal(calls[0].init.body, JSON.stringify({ text: "Hello." }));
  });

  test("the voice follows the session's language", async () => {
    const { fn, calls } = fakeFetch(() => new Response(new Uint8Array(4800)));
    const spokenWith = async (language: string | undefined, voice?: string) => {
      await using session = await createSession(deepgram({ apiKey: "k", fetch: fn, voice }), { language });
      await session.speak("Hola.");
      return new URL(calls.at(-1)!.url).searchParams.get("model");
    };
    assert.equal(await spokenWith(undefined), "aura-2-thalia-en");
    assert.equal(await spokenWith("multi"), "aura-2-thalia-en");
    assert.equal(await spokenWith("es-419"), "aura-2-celeste-es");
    assert.equal(await spokenWith("es", "aura-2-nestor-es"), "aura-2-nestor-es");
    await assert.rejects(spokenWith("hi"), { code: "unsupported", provider: "deepgram" });
  });

  test("speed is refused instead of ignored", async () => {
    const { fn } = fakeFetch(() => new Response(new Uint8Array(0)));
    await using session = await createSession(deepgram({ apiKey: "k", fetch: fn }));
    await assert.rejects(session.speak("Hi.", { speed: 1.2 }).then((r) => r), { code: "unsupported" });
  });

  test("accessToken uses Bearer auth for REST and the bearer subprotocol for streams", async () => {
    const { fn, calls } = fakeFetch(() => Response.json({ results: { channels: [{ alternatives: [{ transcript: "" }] }] } }));
    let protocols: string[] | undefined;
    let opened: FakeSocket | undefined;
    class Socket extends FakeSocket {
      constructor(_url: string, p?: string | string[]) {
        super();
        protocols = p as string[];
        opened = this;
        setTimeout(() => this.dispatch("open"), 0);
      }
    }
    const provider = deepgram({ accessToken: async () => "jwt-123", fetch: fn, WebSocket: Socket });
    await using session = await createSession(provider);
    await session.transcribe(pcmToBytes(tone(100)));
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer jwt-123");
    async function* nothing() {}
    const iterator = session.listen(nothing())[Symbol.asyncIterator]();
    const first = iterator.next();
    await until(() => protocols !== undefined, 1000, "socket");
    assert.deepEqual(protocols, ["bearer", "jwt-123"]);
    // Deepgram closes the stream after CloseStream; the iterator then ends.
    await until(() => opened!.json().some((m) => m.type === "CloseStream"), 1000, "CloseStream");
    opened!.close(1000);
    assert.equal((await first).done, true);
  });

  test("listen turns interim and final Results into partial and final events", async () => {
    let socket: FakeSocket | undefined;
    let url = "";
    class Socket extends FakeSocket {
      constructor(u: string) {
        super();
        url = u;
        socket = this;
        setTimeout(() => this.dispatch("open"), 0);
      }
    }
    await using session = await createSession(deepgram({ apiKey: "k", WebSocket: Socket }));
    async function* audio() {
      yield pcmToBytes(tone(100));
      await tick(30);
    }
    const events: string[] = [];
    const consumer = (async () => {
      for await (const event of session.listen(audio())) events.push(`${event.type}:${event.text}`);
    })();
    await until(() => !!socket && socket.binary().length > 0, 1000, "audio sent");
    const results = (text: string, is_final: boolean, speech_final: boolean, start: number) =>
      JSON.stringify({ type: "Results", start, duration: 0.5, is_final, speech_final, channel: { alternatives: [{ transcript: text, words: [] }] } });
    socket!.receive(results("book a", false, false, 0));
    socket!.receive(results("book a table", true, false, 0));
    socket!.receive(results("for two", false, false, 0.5));
    socket!.receive(results("for two", true, true, 0.5));
    socket!.receive(results("thanks", true, false, 2));
    socket!.receive(JSON.stringify({ type: "UtteranceEnd" }));
    await until(() => socket!.json().some((m) => m.type === "CloseStream"), 1000, "CloseStream");
    socket!.close(1000);
    await consumer;
    assert.deepEqual(events, [
      "partial:book a",
      "partial:book a table",
      "partial:book a table for two",
      "final:book a table for two",
      "partial:thanks",
      "final:thanks",
    ]);
    const query = new URL(url).searchParams;
    assert.equal(query.get("encoding"), "linear16");
    assert.equal(query.get("interim_results"), "true");
    assert.equal(new URL(url).protocol, "wss:");
  });

  test("listVoices maps Aura models", async () => {
    const { fn } = fakeFetch(() =>
      Response.json({
        tts: [{ name: "thalia", canonical_name: "aura-2-thalia-en", languages: ["en-US"], metadata: { tags: ["feminine"] } }],
      }),
    );
    const voices = await deepgram({ apiKey: "k", fetch: fn }).listVoices!({ signal: new AbortController().signal });
    assert.deepEqual(voices, [{ id: "aura-2-thalia-en", name: "thalia", language: "en-US", gender: "female" }]);
  });

  test("a request dropped by the network is retried once, and an aborted one is not", async () => {
    const dropped = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }) });
    let calls = 0;
    let failures = 1;
    const fn = (async () => {
      if (calls++ < failures) throw dropped();
      return Response.json({ results: { channels: [{ alternatives: [{ transcript: "still here" }] }] } });
    }) as unknown as typeof fetch;
    await using session = await createSession(deepgram({ apiKey: "k", fetch: fn }));
    assert.equal((await session.transcribe(pcmToBytes(tone(100)))).text, "still here");
    assert.equal(calls, 2);

    calls = 0;
    failures = Infinity;
    await assert.rejects(session.transcribe(pcmToBytes(tone(100))), { code: "network", message: "deepgram: fetch failed (UND_ERR_SOCKET)" });
    assert.equal(calls, 2);

    const controller = new AbortController();
    calls = 0;
    const aborting = (async () => {
      calls++;
      controller.abort();
      throw dropped();
    }) as unknown as typeof fetch;
    const ctx = { signal: controller.signal, sampleRate: 16000, encoding: "pcm16" as const };
    await assert.rejects(deepgram({ apiKey: "k", fetch: aborting }).transcribe!(tone(100), ctx));
    assert.equal(calls, 1);
  });

  test("a stream refused because of the key is an auth error, not a network error", async () => {
    // WebSocket clients never see the HTTP 401, only a failed connection.
    class Refused extends FakeSocket {
      constructor() {
        super();
        setTimeout(() => this.dispatch("error"), 0);
      }
    }
    async function* audio() {
      yield pcmToBytes(tone(100));
    }
    const listen = async (status: number) => {
      const { fn, calls } = fakeFetch(() => new Response("{}", { status }));
      await using session = await createSession(deepgram({ apiKey: "bad", fetch: fn, WebSocket: Refused }));
      try {
        for await (const _ of session.listen(audio()));
      } finally {
        assert.equal(new URL(calls[0].url).pathname, "/v1/auth/token");
      }
    };
    await assert.rejects(listen(401), { code: "auth", status: 401 });
    await assert.rejects(listen(200), { code: "network" });
  });

  describe("when Deepgram stops answering", () => {
    const never = (init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true }));
    const spare = () =>
      createProvider({
        name: "spare",
        placement: "server",
        capabilities: {},
        async transcribe() {
          return { text: "from the spare" };
        },
        async speak() {
          return tone(200);
        },
      });

    test("speech moves to the next provider, and the stalled request is stopped", async () => {
      const { signals, fn } = stalling();
      await using session = await createSession({ tts: [deepgram({ apiKey: "k", fetch: fn, timeoutMs: 100 }), spare()] });
      const events: PlacementEvent[] = [];
      session.on("placement", (event) => events.push(event));
      const { audio } = await session.speak("Hello there.");
      assert.ok(audio.length > 0);
      assert.equal(events[0].provider, "spare");
      assert.equal(events[0].error?.code, "timeout");
      assert.equal(events[0].error?.message, "deepgram: No answer within 0.1 s");
      assert.equal(signals.length, 1, "a stalled request is not tried again");
      assert.ok(signals[0].aborted);
    });

    test("speech that stalls halfway fails instead of hanging", async () => {
      const { fn } = fakeFetch(
        () => new Response(new ReadableStream({ start: (controller) => controller.enqueue(pcmToBytes(tone(100))) })),
      );
      const ctx = { signal: new AbortController().signal, sampleRate: 16000, encoding: "pcm16" as const };
      let samples = 0;
      await assert.rejects(
        async () => {
          for await (const pcm of deepgram({ apiKey: "k", fetch: fn, timeoutMs: 40 }).speak!("Hello", ctx) as AsyncIterable<Int16Array>) samples += pcm.length;
        },
        { code: "timeout" },
      );
      assert.equal(samples, 1600);
    });

    test("transcribe moves on, but allows for the length of the audio", async () => {
      const { fn } = stalling();
      await using session = await createSession({ stt: [deepgram({ apiKey: "k", fetch: fn, timeoutMs: 40 }), spare()] });
      const started = performance.now();
      assert.equal((await session.transcribe(pcmToBytes(tone(200)))).text, "from the spare");
      // Without the allowance it would give up after 40 ms. Bun's timers can fire a little early.
      assert.ok(performance.now() - started >= 150);
    });

    test("a stream that never opens, or never finishes, is a timeout", async () => {
      class Silent extends FakeSocket {
        constructor(_url: string, opens = true) {
          super();
          if (opens) setTimeout(() => this.dispatch("open"), 0);
        }
      }
      class NeverOpens extends Silent {
        constructor(url: string) {
          super(url, false);
        }
      }
      async function* audio() {
        yield tone(100);
      }
      const { fn, calls } = fakeFetch(() => Response.json({}));
      for (const WebSocket of [NeverOpens, Silent as unknown as typeof NeverOpens]) {
        const ctx = { signal: new AbortController().signal, sampleRate: 16000, encoding: "pcm16" as const };
        await assert.rejects(
          async () => {
            for await (const _ of deepgram({ apiKey: "k", fetch: fn, WebSocket, timeoutMs: 40 }).listen!(audio(), ctx));
          },
          { code: "timeout" },
        );
      }
      assert.equal(calls.length, 0, "a stall is not a refused key, so there is nothing to ask");
    });

    function stalling() {
      const signals: AbortSignal[] = [];
      const fn = ((_: unknown, init: RequestInit) => (signals.push(init.signal!), never(init))) as unknown as typeof fetch;
      return { signals, fn };
    }
  });

  test("deepgramToken calls the grant endpoint with the API key", async () => {
    const { fn, calls } = fakeFetch(() => Response.json({ access_token: "jwt", expires_in: 30 }));
    assert.deepEqual(await deepgramToken({ apiKey: "server-key", ttlSeconds: 60, fetch: fn }), { accessToken: "jwt", expiresIn: 30 });
    assert.equal(calls[0].url, "https://api.deepgram.com/v1/auth/grant");
    assert.equal(calls[0].init.body, JSON.stringify({ ttl_seconds: 60 }));
  });
});
