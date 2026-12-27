import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pcmToBytes } from "../src/audio/pcm.ts";
import { agent, auto, createSession, memoryTransport, type ModelRequest } from "../src/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { assemblyai } from "../src/providers/assemblyai.ts";
import { cartesia } from "../src/providers/cartesia.ts";
import { deepgram } from "../src/providers/deepgram.ts";
import { elevenlabs } from "../src/providers/elevenlabs.ts";
import { groq } from "../src/providers/groq.ts";
import { mock } from "../src/providers/mock.ts";
import { sarvam } from "../src/providers/sarvam.ts";
import type { Provider, ProviderContext, SpeakContext } from "../src/types.ts";
import { languageCode, languageNamed, languageOf } from "../src/util/languages.ts";
import { tellingWords } from "../src/util/turns.ts";
import { FakeSocket, tick, tone, until } from "./helpers.ts";

const BOTH = ["en", "hi"];
const HINDI = "आज दिल्ली में मौसम कैसा है?";
const ENGLISH = "What is the weather like in Delhi today?";

describe("telling languages apart", () => {
  test("the script decides, also in mixed sentences", () => {
    assert.equal(languageOf(HINDI, BOTH), "hi");
    assert.equal(languageOf(ENGLISH, BOTH), "en");
    assert.equal(languageOf("कल की meeting cancel कर दो और Rahul को message भेज दो।", BOTH), "hi");
    assert.equal(languageOf("Please check कर दीजिए।", BOTH), "hi");
    assert.equal(languageOf("Please send the parcel to my friend राहुल in Delhi", BOTH), "en", "a name alone does not count");
    assert.equal(languageOf(ENGLISH, BOTH, { hint: "hi" }), "en", "a wrong guess of the provider does not count either");
  });

  test("the provider decides between languages that share a script", () => {
    assert.equal(languageOf("¿Dónde está mi pedido?", ["en", "es"], { hint: "es", current: "en" }), "es");
    assert.equal(languageOf("¿Dónde está mi pedido?", ["en", "es"], { current: "en" }), "en");
    assert.equal(languageOf("No", ["en", "es"]), undefined);
    assert.equal(languageOf("मला मदत हवी आहे", ["hi", "mr"], { hint: "mr-IN", current: "hi" }), "mr");
  });

  test("Chinese, Japanese and languages outside the call", () => {
    assert.equal(languageOf("今日の天気はどうですか", ["en", "ja"]), "ja");
    assert.equal(languageOf("今天天气怎么样", ["en", "zh"]), "zh");
    assert.equal(languageOf("هار", BOTH), undefined);
    assert.equal(languageOf("42", BOTH), undefined);
  });

  test("codes and names", () => {
    assert.deepEqual(["hi-IN", "hin", "HI", "eng", "od-IN", "or"].map(languageCode), ["hi", "hi", "hi", "en", "or", "or"]);
    assert.equal(languageNamed(["en-IN", "hi"], "English"), "en-IN");
    assert.equal(languageNamed(["en", "hi"], "Urdu"), undefined);
  });

  test("words that people use in any language tell nothing", () => {
    for (const text of ["Okay, thank you.", "Hello?", "Yes.", "ठीक है, धन्यवाद।", "ओके, थैंक यू।", "7"]) assert.equal(tellingWords(text), 0, text);
    assert.equal(tellingWords("How are you?"), 3);
  });
});

/** A provider that hears `turns` in order, and records what it was told and asked to say. */
function recorder(turns: string[], more: Partial<Provider> = {}) {
  const heard: ProviderContext[] = [];
  const said: { text: string; ctx: SpeakContext }[] = [];
  const provider = createProvider({
    name: "recorder",
    ...more,
    async transcribe(_audio, ctx) {
      heard.push(ctx);
      return { text: turns.shift() ?? "" };
    },
    async *speak(text, ctx) {
      said.push({ text, ctx });
      yield new Int16Array(ctx.sampleRate / 50);
    },
  });
  return { provider, heard, said };
}

async function call(turns: string[], answer: (text: string) => string, language: string | string[] = BOTH, more: Partial<Provider> = {}) {
  const count = turns.length;
  const { provider, heard, said } = recorder(turns, more);
  await using session = await createSession(provider, { language, vad: { silenceMs: 200, unfinishedMs: 0 } });
  const { transport, caller } = memoryTransport();
  session.connect(transport);
  const switches: string[] = [];
  const finals: (string | undefined)[] = [];
  session.on("language", ({ from, language: to }) => switches.push(`${from}>${to}`));
  session.on("transcript", (event) => event.type === "final" && finals.push(event.language));
  let answered = 0;
  const done = session.converse((text) => {
    answered++;
    return answer(text);
  });
  for (let i = 1; i <= count; i++) {
    caller.silence(100);
    caller.send(tone(500));
    caller.silence(500);
    await until(() => answered === i && session.history.length === i * 2, 3000, `answer ${i}`);
    await tick(320);
  }
  caller.hangup();
  await done;
  return { session, heard, said, switches, finals };
}

describe("a session with several languages", () => {
  test("follows the caller, and the voice follows too", async () => {
    const { said, heard, switches, finals, session } = await call([ENGLISH, HINDI, "Okay, thank you.", "Can you tell me the price?"], (text) => (languageOf(text, BOTH) === "hi" ? "आज धूप है।" : "It is sunny today, I think."));
    assert.deepEqual(switches, ["en>hi", "hi>en"]);
    assert.deepEqual(finals, ["en", "hi", "hi", "en"]);
    assert.deepEqual(said.slice(0, 2).map(({ ctx }) => [ctx.language, ctx.languages]), [["en", BOTH], ["hi", BOTH]]);
    assert.deepEqual(heard[2].languages, BOTH);
    assert.equal(heard[2].language, "hi", "adapters that know one language only get the last one");
    assert.equal(session.language, "en");
  });

  test("the caller can ask for the other language in this one", async () => {
    const { said, switches } = await call(["Can you speak Hindi please?"], () => "Sure! ज़रूर, मैं हिन्दी बोल सकती हूँ। Just ask me anything you like today.");
    assert.deepEqual(switches, ["en>hi"]);
    assert.equal(said.at(-1)!.ctx.language, "hi", "the voice does not change back within a reply");
  });

  test("a few English words do not end a Hindi conversation", async () => {
    const { switches } = await call([HINDI, "Cancel order", "Yes."], () => "ठीक है, हो गया।", ["hi", "en"]);
    assert.deepEqual(switches, []);
  });

  test("one language stays as it was", async () => {
    const { heard, said, switches, finals } = await call([HINDI], () => "ठीक है, हो गया।", "en");
    assert.deepEqual([heard[0].language, "languages" in heard[0], said[0].ctx.language, "languages" in said[0].ctx], ["en", false, "en", false]);
    assert.deepEqual([switches, finals], [[], [undefined]]);
  });

  test("the turn mode can depend on the languages", async () => {
    const live: ProviderContext[] = [];
    const listen = async function* (audio: AsyncIterable<Int16Array>, ctx: ProviderContext) {
      live.push(ctx);
      for await (const _ of audio);
      yield { type: "final" as const, text: HINDI, startMs: 0, endMs: 1 };
    };
    const turnMode: Provider["turnMode"] = ({ languages }) => (languages ? "batch" : "stream");
    const several = await call([HINDI], () => "ठीक है।", BOTH, { listen, turnMode });
    assert.deepEqual([live.length, several.heard.length], [0, 1]);
    const one = await call([HINDI], () => "ठीक है।", "hi", { listen, turnMode });
    assert.deepEqual([live.length, one.heard.length], [1, 0]);
  });

  test("transcribe and listen say which language they heard, without changing the conversation's", async () => {
    await using session = await createSession(mock({ transcripts: [HINDI, HINDI] }), { language: BOTH });
    assert.equal((await session.transcribe(tone(300))).language, "hi");
    for await (const event of session.listen((async function* () { yield pcmToBytes(tone(300)); })())) if (event.type === "final") assert.equal(event.language, "hi");
    assert.equal(session.language, "en");
    assert.deepEqual(session.languages, BOTH);
  });

  test("refuses lists that make no sense", async () => {
    await assert.rejects(createSession(mock(), { language: [] }), { code: "unsupported" });
    await assert.rejects(createSession(mock(), { language: ["en", "en-US"] }), /same language twice/);
    await assert.rejects(createSession(assemblyai({ apiKey: "k" }), { language: ["hi", "gu"] }), /"gu" is not supported/);
  });

  test("auto() only picks providers that know all of them", () => {
    const names = (list: Provider[]) => list.map(({ name }) => name);
    const { stt, tts } = auto().pipeline({ language: ["en", "hi"] });
    assert.equal(names(stt)[0], "sarvam");
    assert.ok(!names(stt).includes("moonshine") && !names(tts).includes("deepgram") && !names(tts).includes("kokoro"));
    assert.ok(names(stt).includes("deepgram"), "Deepgram hears Hindi, and only cannot speak it");
    assert.throws(() => auto({ prefer: "private" }).pipeline({ language: ["en", "hi"] }), /speaks "en" and "hi"/);
  });

  test("agent() tells the model what it can speak and what the caller speaks now", async () => {
    const seen: string[] = [];
    const model = (request: ModelRequest) => (seen.push(request.instructions), "ठीक है।");
    await using session = await createSession(mock({ transcripts: [ENGLISH, HINDI] }), { language: BOTH });
    await session.converse(agent({ model }));
    assert.match(seen[0], /You speak English and Hindi, and no other languages\. They are speaking English now/);
    assert.match(seen[1], /They are speaking Hindi now/);
  });
});

describe("providers with several languages", () => {
  const ctx = (language: string, languages?: string[]) => ({ signal: new AbortController().signal, sampleRate: 16000, encoding: "pcm16" as const, language, languages });
  /** Opens a live stream and returns the URL it asked for. */
  async function streamUrl(make: (options: { apiKey: string; WebSocket: never; fetch: typeof fetch }) => Provider, languages: string[]): Promise<URLSearchParams> {
    let opened: URL | undefined;
    class Socket extends FakeSocket {
      constructor(url: string) {
        super();
        opened = new URL(url);
      }
    }
    const stop = new AbortController();
    const provider = make({ apiKey: "k", WebSocket: Socket as never, fetch: async () => new Response("{}") });
    const events = provider.listen!((async function* () { yield tone(20); })(), { ...ctx(languages[0], languages), signal: stop.signal })[Symbol.asyncIterator]();
    const next = events.next().catch(() => {});
    await until(() => !!opened, 1000, "the stream");
    stop.abort();
    await next;
    return opened!.searchParams;
  }

  test("live streams are told all languages, or left to detect them", async () => {
    const dg = await streamUrl(deepgram, ["hi-IN", "en"]);
    assert.deepEqual([dg.get("language"), dg.getAll("language_hint")], ["multi", ["hi", "en"]]);
    const ink = await streamUrl(cartesia, ["hi", "en"]);
    assert.deepEqual([ink.get("model"), ink.get("language_hint")], ["ink-2", null]);
    assert.equal((await streamUrl(cartesia, ["hi", "ta"])).get("model"), "ink-preview");
    const eleven = await streamUrl(elevenlabs, ["hi", "en"]);
    assert.deepEqual([eleven.get("language_code"), eleven.getAll("secondary_languages")], [null, ["hi", "en"]]);
    assert.equal((await streamUrl(assemblyai, ["hi", "en"])).get("language_codes"), '["hi","en"]');
    assert.equal((await streamUrl(sarvam, ["hi", "en"])).get("language_code"), "auto");
  });

  test("Deepgram does not hint at languages it would refuse", async () => {
    assert.equal((await streamUrl(deepgram, ["ur", "en"])).get("language"), "ur");
  });

  test("Sarvam and Groq try again when they heard a language that is not in the call", async () => {
    for (const [make, answers, field, code] of [
      [sarvam, [{ transcript: "मला", language_code: "mr-IN" }, { transcript: "मुझे", language_code: "hi-IN" }], "language_code", "hi-IN"],
      [groq, [{ text: "مجھے", language: "Urdu" }, { text: "मुझे", language: "Hindi" }], "language", "hi"],
    ] as const) {
      const asked: (string | null)[] = [];
      const provider = (make as (options: object) => Provider)({
        apiKey: "k",
        fetch: async (_url: string, init: RequestInit) => {
          asked.push((init.body as FormData).get(field) as string | null);
          return Response.json(answers[asked.length - 1]);
        },
      });
      const result = await provider.transcribe!(tone(300), ctx("hi", ["hi", "en"]));
      assert.deepEqual([result.text, asked.length, asked[1]], ["मुझे", 2, code]);
    }
  });

  test("one voice speaks Hindi and English, so the agent stays the same person", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetch = async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(new Uint8Array(4));
    };
    const speak = async (provider: Provider, language: string, languages?: string[]) => {
      for await (const _ of provider.speak!("Hi", ctx(language, languages)) as AsyncIterable<Int16Array>);
      return bodies.pop()!;
    };
    const bulbul = sarvam({ apiKey: "k", fetch: fetch as never });
    const hindi = await speak(bulbul, "hi");
    const english = await speak(bulbul, "en", ["en", "hi"]);
    assert.deepEqual([english.speaker, english.language_code], [hindi.speaker, "en-IN"]);
    assert.notEqual((await speak(bulbul, "en")).speaker, hindi.speaker);
    const sonic = cartesia({ apiKey: "k", fetch: fetch as never });
    assert.deepEqual((await speak(sonic, "en", ["en", "hi"])).voice, (await speak(sonic, "hi")).voice);
  });
});
