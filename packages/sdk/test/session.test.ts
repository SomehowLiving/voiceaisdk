import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pcmToBytes } from "../src/audio/pcm.ts";
import { encodeWav } from "../src/audio/wav.ts";
import { createSession, getSession, listSessions, listVoices, type Session, VoiceError } from "../src/index.ts";
import { createProvider, defineProvider } from "../src/provider/index.ts";
import { mock } from "../src/providers/mock.ts";
import { heardPrefix, SentenceChunker } from "../src/util/sentences.ts";
import { tick } from "./helpers.ts";

describe("transcribe", () => {
  test("returns the text encoded by mock.audio, with words", async () => {
    await using session = await createSession(mock());
    const result = await session.transcribe(mock.audio("cancel my order"));
    assert.equal(result.ok, true);
    assert.equal(result.text, "cancel my order");
    assert.deepEqual(result.words.map((w) => w.text), ["cancel", "my", "order"]);
    assert.equal(result.provider, "mock");
  });

  test("accepts WAV, ArrayBuffer, Blob and streams", async () => {
    await using session = await createSession(mock());
    const wav = encodeWav(mock.samples("wav input"), 16000);
    assert.equal((await session.transcribe(wav)).text, "wav input");
    assert.equal((await session.transcribe(mock.audio("buffer").buffer as ArrayBuffer)).text, "buffer");
    assert.equal((await session.transcribe(new Blob([mock.audio("blob") as BlobPart]))).text, "blob");
    const bytes = mock.audio("stream");
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 11));
        controller.enqueue(bytes.subarray(11));
        controller.close();
      },
    });
    assert.equal((await session.transcribe(stream)).text, "stream");
  });

  test("resolves ok: false instead of throwing for no speech and bad audio", async () => {
    await using session = await createSession(mock());
    assert.deepEqual(
      { ok: false, reason: "no_speech" },
      pick(await session.transcribe(new Uint8Array(3200)), "ok", "reason"),
    );
    assert.deepEqual(pick(await session.transcribe(new Uint8Array(0)), "ok", "reason"), { ok: false, reason: "no_speech" });
    assert.deepEqual(pick(await session.transcribe(new Uint8Array(3)), "ok", "reason"), { ok: false, reason: "unsupported_audio" });
  });

  test("reports a timeout as ok: false", async () => {
    await using session = await createSession(mock({ latencyMs: 200 }));
    const result = await session.transcribe(mock.audio("slow"), { timeoutMs: 20 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "timeout");
  });

  test("scripted transcripts override the audio", async () => {
    await using session = await createSession(mock({ transcripts: ["first", "second"] }));
    assert.equal((await session.transcribe(new Uint8Array(320))).text, "first");
    assert.equal((await session.transcribe(new Uint8Array(320))).text, "second");
  });
});

describe("listen", () => {
  test("yields partial then final for each utterance in the stream", async () => {
    await using session = await createSession(mock());
    async function* audio() {
      yield mock.audio("hello there");
      yield new Uint8Array(16000);
      yield mock.audio("goodbye");
    }
    const events: string[] = [];
    for await (const event of session.listen(audio())) events.push(`${event.type}:${event.text}`);
    assert.deepEqual(events, ["partial:hello there", "final:hello there", "partial:goodbye", "final:goodbye"]);
  });

  test("segments audio at pauses for providers that only transcribe clips", async () => {
    const clipsOnly = createProvider({
      name: "clips",
      placement: "server",
      async transcribe(audio) {
        return { text: `clip of ${Math.round(audio.length / 1600) * 100}ms` };
      },
    });
    await using session = await createSession({ stt: clipsOnly });
    async function* audio() {
      yield mock.audio("x".repeat(10)); // ~0.6 s of loud audio
      yield new Uint8Array(32000); // 1 s of silence
      yield mock.audio("y".repeat(10));
      yield new Uint8Array(32000);
    }
    const finals: string[] = [];
    for await (const event of session.listen(audio())) if (event.type === "final") finals.push(event.text);
    assert.equal(finals.length, 2);
  });

  test("a provider that takes over hears what the failed one had not finished", async () => {
    const second = (ms: number) => Math.round(ms / 100) / 10;
    const listener = (name: string, failAfter?: number) => {
      const heard: number[] = [];
      const provider = createProvider({
        name,
        async *listen(audio) {
          let ms = 0;
          for await (const chunk of audio) {
            ms += chunk.length / 16;
            heard.push(chunk[0]);
            if (failAfter && heard.length === 1) yield { type: "final", text: `${name} one`, startMs: 0, endMs: ms };
            if (heard.length === failAfter) throw new VoiceError("network", { provider: name });
          }
          yield { type: "final", text: `${name} rest`, startMs: 0, endMs: ms, words: [{ text: "rest", startMs: 0, endMs: ms }] };
        },
      });
      return { provider, heard };
    };
    const chunk = (mark: number) => pcmToBytes(new Int16Array(16000).fill(mark));
    // The input may still be running when the first provider fails, or it may have ended already.
    for (const live of [true, false]) {
      const first = listener("first", 3);
      const backup = listener("backup");
      await using session = await createSession({ stt: [first.provider, backup.provider] });
      async function* audio() {
        for (const mark of [1, 2, 3, 4]) {
          if (live) await tick(5);
          yield chunk(mark);
        }
      }
      const events: string[] = [];
      for await (const event of session.listen(audio())) {
        events.push(`${event.text} ${second(event.startMs)}-${second(event.endMs)}`);
        if (event.words) assert.deepEqual(event.words, [{ text: "rest", startMs: event.startMs, endMs: event.endMs }]);
      }
      assert.deepEqual(backup.heard, [2, 3, 4], "only audio without a final transcript is replayed");
      assert.deepEqual(events, ["first one 0-1", "backup rest 1-4"], "times stay relative to the whole stream");
    }
  });

  test("stopping early does not hang on an endless input", async () => {
    await using session = await createSession(mock());
    async function* endless() {
      yield mock.audio("one");
      for (;;) {
        await tick(5);
        yield new Uint8Array(320);
      }
    }
    for await (const event of session.listen(endless())) {
      if (event.type === "final") break;
    }
  });
});

describe("speak and say", () => {
  test("speak resolves audio, and iteration yields the same audio in chunks", async () => {
    await using session = await createSession(mock());
    const speech = session.speak("Your order has shipped. It arrives Thursday.");
    let iterated = 0;
    for await (const chunk of speech) iterated += chunk.data.length;
    const result = await speech;
    assert.equal(result.ok, true);
    assert.equal(result.audio.length, iterated);
    assert.equal(result.text, "Your order has shipped. It arrives Thursday.");
    assert.ok(result.durationMs > 1000);
  });

  test("speak accepts streaming text and splits it into sentences", async () => {
    await using session = await createSession(mock());
    async function* tokens() {
      for (const token of ["Sure", ".", " Your", " table", " is", " booked", " for", " seven", ".", " See you", " then"]) yield token;
    }
    const result = await session.speak(tokens());
    assert.equal(result.text, "Sure. Your table is booked for seven. See you then");
  });

  test("formats: wav has a header, mulaw is one byte per sample, opus is refused", async () => {
    await using session = await createSession(mock(), { sampleRate: 8000 });
    const wav = await session.speak("Hi.", { format: "wav" });
    assert.equal(new TextDecoder().decode(wav.audio.subarray(0, 4)), "RIFF");
    const pcm = await session.speak("Hi.");
    const mulaw = await session.speak("Hi.", { format: "mulaw" });
    assert.equal(mulaw.audio.length * 2, pcm.audio.length);
    assert.throws(() => session.speak("Hi.", { format: "opus" }), { code: "unsupported" });
  });

  test("cancel resolves ok: false with partial audio", async () => {
    await using session = await createSession(mock());
    const speech = session.speak("One. Two. Three. Four. Five. Six. Seven.");
    speech.cancel();
    const result = await speech;
    assert.equal(result.ok, false);
  });

  test("say without a transport resolves the audio and emits speech events", async () => {
    await using session = await createSession(mock());
    const events: string[] = [];
    session.on("speech.start", () => events.push("start"));
    session.on("speech.end", () => events.push("end"));
    const name = "Ada";
    const result = await session.say`Hello ${name}, welcome back.`;
    assert.equal(result.text, "Hello Ada, welcome back.");
    assert.deepEqual(events, ["start", "end"]);
  });

  test("usage counts audio and characters", async () => {
    await using session = await createSession(mock());
    await session.transcribe(mock.audio("abc"));
    await session.speak("Hello.");
    const usage = session.usage();
    assert.ok(usage.audioInMs > 0);
    assert.ok(usage.audioOutMs > 0);
    assert.equal(usage.characters, 6);
  });
});

describe("options are never silently ignored", () => {
  test("unknown options, bad sample rates and opus input throw unsupported", async () => {
    await assert.rejects(createSession(mock(), { colour: "blue" } as never), { code: "unsupported" });
    await assert.rejects(createSession(mock(), { sampleRate: 44100 as never }), { code: "unsupported" });
    await assert.rejects(createSession(mock(), { encoding: "opus" }), { code: "unsupported" });
    await assert.rejects(createSession(mock(), { vad: { silenceMS: 300 } as never }), { code: "unsupported" });
  });

  test("voice needs every text-to-speech provider to support voices", async () => {
    const plain = createProvider({ name: "plain", async *speak() {} });
    await assert.rejects(createSession({ tts: [mock(), plain] }, { voice: "mock-a" }), { code: "unsupported", provider: "plain" });
    await using ok = await createSession(mock(), { voice: "mock-a" });
    assert.equal(ok.voice, "mock-a");
  });

  test("language is checked against providers that declare languages", async () => {
    const english = createProvider({ name: "english", languages: ["en"], async transcribe() {
      return { text: "" };
    } });
    await assert.rejects(createSession({ stt: english }, { language: "de" }), { code: "unsupported" });
    await using ok = await createSession({ stt: english }, { language: "en-GB" });
    assert.equal(ok.language, "en-GB");
  });

  test("pause and resume throw unsupported", async () => {
    await using session = await createSession(mock());
    assert.throws(() => session.pause(), { code: "unsupported" });
  });
});

describe("lifecycle and registry", () => {
  test("close is idempotent and later calls throw closed", async () => {
    const session = await createSession(mock());
    const closes: string[] = [];
    session.on("close", ({ reason }) => closes.push(reason));
    await Promise.all([session.close(), session.close()]);
    await session.close();
    assert.deepEqual(closes, ["closed"]);
    assert.equal(session.state, "closed");
    await assert.rejects(session.transcribe(mock.audio("x")), (error) => VoiceError.is(error, "closed"));
  });

  test("a key returns the live session; getSession and listSessions find it", async () => {
    const provider = mock({ name: "keyed" });
    const first = await createSession(provider, { key: "caller:+15550100" });
    const again = await createSession(mock({ name: "keyed" }), { key: "caller:+15550100" });
    assert.equal(again, first);
    assert.equal(await getSession(provider, first.id), first);
    const listed = await listSessions(provider);
    assert.deepEqual(listed.map((s) => [s.id, s.key, s.state]), [[first.id, "caller:+15550100", "open"]]);
    await first.close();
    await assert.rejects(getSession(provider, first.id), { code: "closed" });
    assert.equal((await listSessions(provider)).length, 0);
  });

  // The session's own timers do not keep Node running, so something here has to.
  const closeReason = (session: Session) =>
    new Promise((resolve, reject) => {
      const limit = setTimeout(() => reject(new Error("the session did not close")), 5_000);
      session.on("close", ({ reason }) => {
        clearTimeout(limit);
        resolve(reason);
      });
    });

  test("idleTimeoutMs closes a session with no audio", async () => {
    const session = await createSession(mock(), { idleTimeoutMs: 30 });
    const reason = await closeReason(session);
    assert.equal(reason, "idle");
  });

  test("timeoutMs is a hard limit", async () => {
    const session = await createSession(mock(), { timeoutMs: 30 });
    const reason = await closeReason(session);
    assert.equal(reason, "timeout");
  });

  test("listVoices and defineProvider", async () => {
    assert.deepEqual((await listVoices(mock())).map((v) => v.id), ["mock-a", "mock-b"]);
    const echo = defineProvider((options: { prefix?: string } = {}) => ({
      name: "echo",
      placement: "server",
      async transcribe(audio) {
        return { text: `${options.prefix ?? ""}${audio.length}` };
      },
    }));
    await using session = await createSession(echo({ prefix: "n=" }));
    assert.equal((await session.transcribe(new Uint8Array(3200))).text, "n=1600");
    await assert.rejects(listVoices(echo()), { code: "unsupported" });
  });
});

describe("SentenceChunker", () => {
  test("a comma near the start does not stop the first piece from ending at a later one", () => {
    const chunker = new SentenceChunker();
    assert.deepEqual(chunker.push("Well, the museum opens at nine, and closes at"), ["Well, the museum opens at nine,"]);
    assert.deepEqual(chunker.push(" six, except on Monday"), [], "only the first piece may end early");
  });

  test("does not break after titles, initials and common abbreviations", () => {
    const split = (text: string) => {
      const chunker = new SentenceChunker();
      const rest = chunker.push(text);
      const last = chunker.flush();
      return last ? [...rest, last] : rest;
    };
    assert.deepEqual(split("Ask Mr. Quilter. He knows Dr. J. Smith."), ["Ask Mr. Quilter.", "He knows Dr. J. Smith."]);
    assert.deepEqual(split("So do I. Really."), ["So do I.", "Really."]);
    assert.deepEqual(split("I bought milk, bread, e.g. rye. Fine."), ["I bought milk, bread, e.g. rye.", "Fine."]);
    assert.deepEqual(split("Meet me at 5 p.m. Bring a coat."), ["Meet me at 5 p.m.", "Bring a coat."]);
  });

  test("splits at sentence ends and keeps decimals together", () => {
    const chunker = new SentenceChunker();
    assert.deepEqual(chunker.push("It costs 3.50 dollars. "), ["It costs 3.50 dollars."]);
    assert.deepEqual(chunker.push("Anything else? Yes"), ["Anything else?"]);
    assert.equal(chunker.flush(), "Yes");
  });

  test("ends Hindi, Chinese and Japanese sentences at their own punctuation", () => {
    const hindi = new SentenceChunker();
    assert.deepEqual(hindi.push("आपका ऑर्डर मिल गया है। वह कल"), ["आपका ऑर्डर मिल गया है।"]);
    assert.equal(hindi.flush(), "वह कल");
    const japanese = new SentenceChunker();
    assert.deepEqual(japanese.push("こんにちは。"), [], "a closing quote could still follow");
    assert.deepEqual(japanese.push("「はい。」ご注文は明日届きます。"), ["こんにちは。", "「はい。」"]);
    assert.equal(japanese.flush(), "ご注文は明日届きます。");
  });

  test("starts the first piece at a comma once it is long enough", () => {
    const chunker = new SentenceChunker();
    assert.deepEqual(chunker.push("Thanks for waiting on the line, I found your booking"), ["Thanks for waiting on the line,"]);
  });
});

test("heardPrefix counts words, or characters where a language has no spaces", () => {
  assert.equal(heardPrefix("आपका ऑर्डर कल आएगा", 0.5), "आपका ऑर्डर");
  assert.equal(heardPrefix("ご注文は明日届きます", 0.5), "ご注文は明");
});

function pick<T extends object, K extends keyof T>(value: T, ...keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((k) => [k, value[k]])) as Pick<T, K>;
}
