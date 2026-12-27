import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createSession, memoryTransport, type SessionOptions } from "../src/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { mock } from "../src/providers/mock.ts";
import type { Provider } from "../src/types.ts";
import { overheard, unfinished } from "../src/util/turns.ts";
import { silence, tick, tone, until } from "./helpers.ts";

const talking = { agent: "We open at nine and close at six every day.", asked: false, agentDone: false, final: true };

describe("overheard", () => {
  test("words that only show the caller is listening", () => {
    for (const text of ["Okay.", "yeah, right", "Mm-hmm", "uh-huh okay", "Got it.", "हाँ, ठीक है।", "हां जी", "अच्छा", "haan theek hai", "சரி", "ठीक है okay", "d'accord", "vale, claro", "はい", "そうですね"]) {
      assert.equal(overheard(text, talking).kind, "acknowledgement", text);
    }
  });

  test("words that ask for the floor, even when they start with an acknowledgement", () => {
    for (const text of ["Stop.", "okay stop", "yeah but what about Sunday", "no", "नहीं", "हाँ लेकिन कल", "रुको", "wait", "sorry", "are you open today"]) {
      assert.equal(overheard(text, talking).kind, "speech", text);
    }
  });

  test("an acknowledgement answers a question, or a silence", () => {
    assert.equal(overheard("haan", { ...talking, asked: true }).kind, "speech");
    assert.equal(overheard("okay", { ...talking, agentDone: true }).kind, "speech");
  });

  test("the agent's own words are echo, also when a few are misheard", () => {
    for (const text of ["We open at nine and close at six", "open at nine", "we open at mine and close at six every day"]) {
      assert.equal(overheard(text, talking).kind, "echo", text);
      assert.equal(overheard(text, { ...talking, agentDone: true }).kind, "echo", text);
    }
    const hindi = { ...talking, agent: "आपका ऑर्डर कल शाम तक पहुँच जाएगा।" };
    assert.equal(overheard("आपका ऑर्डर कल शाम तक पहुंच जाएगा", hindi).kind, "echo");
  });

  test("the caller's words after an echo are kept, without the echo", () => {
    assert.deepEqual(overheard("We open at nine and close wait stop", talking), { kind: "speech", text: "wait stop" });
    assert.deepEqual(overheard("open at nine and close at six what about Sundays then", talking), { kind: "speech", text: "what about Sundays then" });
  });

  test("the caller's words between two pieces of echo are kept", () => {
    const text = "We open at nine and close at six what about public holidays every day";
    const agent = { ...talking, agent: "We open at nine and close at six. Every day is the same here." };
    assert.deepEqual(overheard(text, agent), { kind: "speech", text: "what about public holidays" });
  });

  test("numbers may come back written differently", () => {
    assert.equal(overheard("We open at 9 and close at 6", talking).kind, "echo");
    assert.equal(overheard("close at seven", talking).kind, "speech");
    const hindi = { ...talking, agent: "हमारी दुकान सुबह नौ बजे से शाम छह बजे तक खुली रहती है।" };
    assert.equal(overheard("हमारी दुकान सुबह 9:00 बजे से शाम 6:00 बजे तक", hindi).kind, "echo");
    assert.deepEqual(overheard("हमारी दुकान सुबह 9:00 बजे से शाम 6:00 बजे तक है। त्यौहार के दिन क्या होता है?", hindi), {
      kind: "speech",
      text: "है। त्यौहार के दिन क्या होता है?",
    });
  });

  test("half a word is not a new word", () => {
    const hindi = { ...talking, final: false, agent: "हमारी दुकान सुबह नौ बजे खुलती है।" };
    assert.equal(overheard("हमारी दुक", hindi).kind, "unsure");
    assert.equal(overheard("हाँ ठी", hindi).kind, "unsure");
    assert.equal(overheard("हाँ लेकिन", hindi).kind, "speech");
  });

  test('the agent saying "wait" does not stop itself, but a caller who says only that does', () => {
    const agent = { ...talking, agent: "Please wait while I look that up." };
    assert.equal(overheard("please wait", { ...agent, final: false }).kind, "unsure");
    assert.equal(overheard("please wait while I look", agent).kind, "echo");
    assert.equal(overheard("wait", agent).kind, "speech");
  });

  test("a short answer that repeats the agent counts once the agent is done", () => {
    const offer = { ...talking, agent: "Would you like the small or the large?" };
    assert.equal(overheard("the large", offer).kind, "echo");
    assert.equal(overheard("the large", { ...offer, agentDone: true }).kind, "speech");
  });

  test("a growing transcript is not judged on one word, unless that word is a command", () => {
    const partial = { ...talking, final: false };
    assert.equal(overheard("okay", partial).kind, "unsure");
    assert.equal(overheard("what", partial).kind, "unsure");
    assert.equal(overheard("open at", partial).kind, "unsure");
    assert.equal(overheard("what about", partial).kind, "speech");
    assert.equal(overheard("stop", partial).kind, "speech");
  });
});

describe("unfinished", () => {
  test("sentences that promise more", () => {
    for (const text of ["My order number is.", "my name is", "I want to", "I'd like a pizza and", "Well,", "45 72", "four five", "I live at the", "my order number"]) {
      assert.equal(unfinished(text), true, text);
    }
    for (const text of ["मेरा ऑर्डर नंबर है।", "मेरा नाम", "मुझे पिज़्ज़ा चाहिए और", "mera order number hai"]) assert.equal(unfinished(text, "hi-IN"), true, text);
    assert.equal(unfinished("Mi número de pedido es", "es"), true);
  });

  test("sentences that are complete", () => {
    for (const text of ["What are your hours?", "yes it is", "seven", "My order number is 4572.", "I forgot my order number", "Where are you from?", "okay", "I think so", "what is your name"]) {
      assert.equal(unfinished(text), false, text);
    }
    for (const text of ["मेरा ऑर्डर नंबर 4572 है।", "यह मेरा नंबर है", "ठीक है"]) assert.equal(unfinished(text, "hi"), false, text);
  });

  test("a language without a list never waits for words", () => {
    assert.equal(unfinished("ja ale", "pl"), false);
  });
});

/** Starts a call in which the agent is in the middle of a long reply. */
async function midReply(options: SessionOptions = {}, providers: { stt?: Provider; reply?: string } = {}) {
  const session = await createSession({ stt: providers.stt ?? mock(), tts: mock() }, options);
  const { transport, caller } = memoryTransport({ playback: "manual" });
  session.connect(transport);
  const asked: string[] = [];
  const ignored: string[] = [];
  const said: string[] = [];
  const cuts: string[] = [];
  session.on("ignored", (e) => ignored.push(`${e.reason}: ${e.text}`));
  session.on("transcript", (e) => said.push(e.text));
  session.on("interrupt", (e) => cuts.push(e.heard));
  const reply = providers.reply ?? "We open at nine and close at six every day. On Sundays we stay closed. Parking is free for all guests.";
  const done = session.converse((text) => {
    asked.push(text);
    return asked.length === 1 ? reply : "Sure.";
  });
  caller.send(mock.samples("tell me your hours"));
  caller.silence(1000);
  await until(() => transport.written() > 16000, 3000, "the reply");
  caller.listen(16000);
  const finish = async () => {
    caller.hangup();
    await done;
    await session.close();
  };
  return { session, transport, caller, asked, ignored, said, cuts, finish };
}

describe("talking over the agent", () => {
  test("an acknowledgement neither stops the reply nor gets an answer", async () => {
    const call = await midReply();
    call.caller.send(mock.samples("haan theek hai"));
    call.caller.silence(1000);
    await until(() => call.ignored.length === 1, 3000, "the acknowledgement");
    assert.deepEqual(call.ignored, ["acknowledgement: haan theek hai"]);
    assert.deepEqual(call.said, ["tell me your hours"]);
    assert.equal(call.caller.clears, 0);
    call.caller.listen();
    await until(() => call.session.history.length === 2, 3000, "the whole reply");
    assert.equal(call.session.history[1].interrupted, undefined);
    await call.finish();
    assert.deepEqual(call.asked, ["tell me your hours"]);
  });

  test("an acknowledgement whose transcript arrives after the reply still gets no answer", async () => {
    const call = await midReply({}, { stt: mock({ latencyMs: 300 }) });
    call.caller.send(mock.samples("okay"));
    call.caller.silence(1000);
    await tick(20);
    call.caller.listen();
    await until(() => call.ignored.length === 1, 3000, "the acknowledgement");
    await call.finish();
    assert.deepEqual(call.asked, ["tell me your hours"]);
  });

  test("the agent's own voice neither stops the reply nor gets an answer", async () => {
    const call = await midReply();
    call.caller.send(mock.samples("open at nine and close at six"));
    call.caller.silence(1000);
    await until(() => call.ignored.length === 1, 3000, "the echo");
    assert.match(call.ignored[0], /^echo/);
    assert.equal(call.caller.clears, 0);
    await call.finish();
    assert.deepEqual(call.asked, ["tell me your hours"]);
  });

  test("an answer to a question the agent just asked is not brushed off", async () => {
    const call = await midReply({}, { reply: "Book it? I can also hold it for you until tomorrow evening." });
    call.caller.send(mock.samples("yes"));
    call.caller.silence(1000);
    await until(() => call.asked.length === 2, 3000, "the answer");
    assert.equal(call.asked[1], "yes");
    assert.equal(call.caller.clears, 1);
    await call.finish();
  });

  test("a caller who keeps talking stops the reply before their turn ends", async () => {
    const call = await midReply();
    // No silence follows, so only the words can stop it. mock() transcribes whole clips, like Whisper does.
    call.caller.send(mock.samples("what about Sundays"));
    await until(() => call.cuts.length === 1, 2000, "the interruption");
    await call.finish();
  });

  test("live transcripts stop the reply as soon as the words are clear, and never show the echo", async () => {
    let write!: (text: string) => void;
    const live = createProvider({
      name: "live",
      turnMode: "stream",
      capabilities: { streamingStt: true },
      async *listen(audio) {
        const texts: string[] = [];
        let wake = () => {};
        let ended = false;
        write = (text) => (texts.push(text), wake());
        void (async () => {
          for await (const _ of audio);
          ended = true;
          wake();
        })();
        let last = "";
        for (;;) {
          while (texts.length) yield { type: "partial" as const, text: (last = texts.shift()!), startMs: 0, endMs: 0 };
          if (ended) break;
          await new Promise<void>((resolve) => (wake = resolve));
        }
        yield { type: "final" as const, text: last || "tell me your hours", startMs: 0, endMs: 0 };
      },
    });
    const call = await midReply({}, { stt: live });
    call.said.length = 0;
    call.caller.send(tone(400));
    await tick(20);
    write("open at");
    write("open at nine and close");
    await tick(20);
    assert.equal(call.cuts.length, 0);
    write("open at nine and close stop please");
    await until(() => call.cuts.length === 1, 1000, "the interruption");
    assert.deepEqual(call.said, ["stop please"]);
    call.caller.send(silence(1000));
    await until(() => call.asked.length === 2, 3000, "the answer");
    assert.equal(call.asked[1], "stop please");
    await call.finish();
  });

  test('interruptions: "immediate" stops at any speech', async () => {
    const call = await midReply({ interruptions: "immediate" });
    call.caller.send(mock.samples("okay"));
    await until(() => call.caller.clears === 1, 300, "the interruption");
    await call.finish();
  });
});

describe("pausing in the middle of a sentence", () => {
  async function pause(first: string, then: string | undefined, options: SessionOptions = {}) {
    await using session = await createSession(mock(), options);
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const asked: string[] = [];
    const done = session.converse((text) => {
      asked.push(text);
      return "Thanks.";
    });
    caller.send(mock.samples(first));
    caller.silence(800);
    const started = Date.now();
    await tick(300);
    const early = asked.length;
    if (then) {
      caller.send(mock.samples(then));
      caller.silence(800);
    }
    await until(() => asked.length >= 1, 3000, "an answer");
    const waited = Date.now() - started;
    await tick(50);
    caller.hangup();
    await done;
    return { asked, early, waited };
  }

  test("waits for the rest and answers once", async () => {
    const { asked, early } = await pause("My order number is", "4572");
    assert.equal(early, 0);
    assert.deepEqual(asked, ["My order number is 4572"]);
  });

  test("answers anyway when nothing more comes", async () => {
    const { asked, waited } = await pause("My order number is", undefined, { vad: { unfinishedMs: 600 } });
    assert.deepEqual(asked, ["My order number is"]);
    assert.ok(waited >= 550, `waited ${waited} ms`);
  });

  test("does not wait after a complete sentence, or when told not to", async () => {
    assert.equal((await pause("What are your hours", undefined)).early, 1);
    assert.equal((await pause("My order number is", undefined, { vad: { unfinishedMs: 0 } })).early, 1);
  });
});

test("a noise while the agent thinks does not swallow the question", async () => {
  await using session = await createSession(mock());
  const { transport, caller } = memoryTransport();
  session.connect(transport);
  const asked: string[] = [];
  const done = session.converse(async (text, { signal }) => {
    asked.push(text);
    if (asked.length === 1) await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
    return "We open at nine.";
  });
  caller.send(mock.samples("what are your hours"));
  caller.silence(800);
  await until(() => asked.length === 1, 3000, "the question");
  caller.send(tone(400)); // A cough: sound, but no words.
  caller.silence(1000);
  await until(() => session.history.length === 2, 3000, "the answer");
  caller.hangup();
  await done;
  assert.deepEqual(asked, ["what are your hours", "what are your hours"]);
});
