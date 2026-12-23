import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createSession, memoryTransport, type TurnMetrics } from "../src/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { mock } from "../src/providers/mock.ts";
import { tick, until } from "./helpers.ts";

describe("converse without a transport", () => {
  test("mock transcripts drive the turns and converse resolves when they run out", async () => {
    await using session = await createSession(mock({ transcripts: ["hi", "what are your hours?"] }));
    const seen: string[] = [];
    await session.converse(async (text, { history }) => {
      seen.push(`${text} (${history.length} earlier)`);
      return "We open at nine.";
    });
    assert.deepEqual(seen, ["hi (0 earlier)", "what are your hours? (2 earlier)"]);
    assert.equal(session.history.length, 4);
  });

  test("other providers need a transport", async () => {
    await using session = await createSession(mock());
    await assert.rejects(session.converse(() => "hi"), { code: "unsupported" });
    await assert.rejects(session.converse(), { code: "unsupported" });
  });
});

describe("converse over a transport", () => {
  test("answers each turn and resolves when the caller hangs up", async () => {
    await using session = await createSession(mock());
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const metrics: TurnMetrics[] = [];
    session.on("metrics", (m) => metrics.push(m));
    const done = session.converse((text) => `You said: ${text}`);
    caller.silence(300);
    caller.send(mock.samples("what are your hours"));
    caller.silence(1000);
    await until(() => session.history.length === 2, 3000, "first reply");
    caller.hangup();
    await done;
    assert.deepEqual(session.history, [
      { role: "user", text: "what are your hours" },
      { role: "assistant", text: "You said: what are your hours" },
    ]);
    assert.equal(metrics.length, 1);
    assert.equal(typeof metrics[0].totalMs, "number");
    assert.ok(caller.output().length > 0);
    // After the caller leaves, a new transport can attach.
    session.connect(memoryTransport().transport);
  });

  test("a sentence cut off while its audio is still arriving is not reported as heard in full", async () => {
    // 600 ms of a much longer sentence has arrived, and the caller has heard all of it.
    const slow = createProvider({
      name: "slow",
      async *speak(_text, { signal, sampleRate }) {
        yield new Int16Array(sampleRate * 0.6);
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      },
    });
    await using session = await createSession({ stt: mock(), tts: slow });
    const { transport, caller } = memoryTransport({ playback: "manual" });
    session.connect(transport);
    const heard: string[] = [];
    session.on("interrupt", (e) => heard.push(e.heard));
    const done = session.converse(() => "One two three four five six seven eight nine ten.");
    caller.send(mock.samples("count for me"));
    caller.silence(1000);
    await until(() => transport.written() > 0, 3000, "first audio");
    caller.listen();
    caller.send(mock.samples("stop"));
    await until(() => heard.length === 1, 3000, "interrupt");
    caller.hangup();
    await done;
    // 49 characters at about 60 ms each is 2.9 s, so 600 ms is about a fifth of it.
    assert.deepEqual(heard, ["One two"]);
  });

  test("barge-in stops the reply, clears queued audio and keeps only the heard words in history", async () => {
    await using session = await createSession(mock({ msPerCharacter: 60 }));
    const { transport, caller } = memoryTransport({ playback: "manual" });
    session.connect(transport);
    const interrupts: { heard: string; text: string }[] = [];
    session.on("interrupt", (e) => interrupts.push(e));
    const ends: boolean[] = [];
    session.on("speech.end", (e) => ends.push(e.interrupted));
    const story = "Once upon a time. There was a fox. The fox ran far away. The end.";
    const done = session.converse((text) => (text === "tell me a story" ? story : "Okay, stopping."));

    caller.send(mock.samples("tell me a story"));
    caller.silence(1000);
    // Wait until the whole reply is queued (60 ms per character at 16 kHz).
    const total = Math.round((story.replace(/ (?=[A-Z])/g, "").length * 60 * 16000) / 1000);
    await until(() => transport.written() >= total - 16000, 3000, "reply queued");
    // The caller hears the first sentence (17 chars) and half of the second (16 chars).
    caller.listen(17 * 960 + 8 * 960);
    caller.send(mock.samples("stop"));
    caller.silence(1000);
    await until(() => interrupts.length === 1, 3000, "interrupt");
    // Keep "hearing" whatever is queued so the second reply can finish playing.
    await until(() => (caller.listen(), session.history.length === 4), 3000, "second reply");
    caller.hangup();
    await done;

    assert.equal(caller.clears, 1);
    assert.equal(interrupts.length, 1);
    assert.equal(interrupts[0].heard, "Once upon a time. There was");
    assert.equal(interrupts[0].text.startsWith("Once upon a time. There was a fox."), true);
    assert.deepEqual(session.history[1], { role: "assistant", text: "Once upon a time. There was", interrupted: true });
    assert.deepEqual(session.history[2], { role: "user", text: "stop" });
    assert.deepEqual(ends, [true, false]);
  });

  test("with interruptions off the reply plays to the end", async () => {
    await using session = await createSession(mock(), { interruptions: false });
    const { transport, caller } = memoryTransport({ playback: "manual" });
    session.connect(transport);
    const done = session.converse((text) => `Reply to ${text}. It has two sentences.`);
    caller.send(mock.samples("first"));
    caller.silence(1000);
    await until(() => transport.written() > 0, 3000, "reply queued");
    caller.send(mock.samples("second"));
    caller.silence(1000);
    await tick(50);
    assert.equal(caller.clears, 0);
    caller.listen();
    await until(() => session.history.length >= 2, 3000, "first turn recorded");
    caller.listen();
    await until(() => session.history.length === 4, 3000, "second turn answered");
    caller.listen();
    caller.hangup();
    await done;
    assert.equal(session.history[1].interrupted, undefined);
    assert.equal(session.history[2].text, "second");
  });

  test("a caller who keeps talking gets one answer to the whole sentence", async () => {
    // Slow transcription: the second part starts before the first part's transcript is back.
    await using session = await createSession(mock({ latencyMs: 150 }));
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const heard: string[] = [];
    const done = session.converse((text) => {
      heard.push(text);
      return "Done.";
    });
    caller.send(mock.samples("I want to book"));
    caller.silence(800);
    caller.send(mock.samples("a table for two"));
    caller.silence(800);
    await until(() => heard.length === 1, 3000, "merged turn");
    caller.hangup();
    await done;
    assert.deepEqual(heard, ["I want to book a table for two"]);
  });

  test("talking over a slow handler aborts its signal and merges the turns", async () => {
    await using session = await createSession(mock());
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const calls: string[] = [];
    let aborted = false;
    const done = session.converse(async (text, { signal }) => {
      calls.push(text);
      if (calls.length === 1) {
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        aborted = signal.aborted;
        return "too late";
      }
      return "Got it.";
    });
    caller.send(mock.samples("I need"));
    caller.silence(800);
    await until(() => calls.length === 1, 3000, "handler called");
    caller.send(mock.samples("a refund"));
    caller.silence(800);
    await until(() => session.history.length === 2, 3000, "answer");
    caller.hangup();
    await done;
    assert.equal(aborted, true);
    assert.deepEqual(calls, ["I need", "I need a refund"]);
    assert.deepEqual(session.history, [
      { role: "user", text: "I need a refund" },
      { role: "assistant", text: "Got it." },
    ]);
  });

  test("streams handler text into speech sentence by sentence", async () => {
    await using session = await createSession(mock());
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const starts: string[] = [];
    session.on("speech.start", (e) => starts.push(e.text));
    const done = session.converse(async function* () {
      yield "Let me check";
      yield ". ";
      await tick(20);
      yield "You are booked.";
    });
    caller.send(mock.samples("am I booked"));
    caller.silence(900);
    await until(() => session.history.length === 2, 3000, "reply");
    caller.hangup();
    await done;
    assert.deepEqual(starts, ["Let me check."]);
    assert.equal(session.history[1].text, "Let me check. You are booked.");
  });

  test("vad: false lets the provider's own endpointing end turns", async () => {
    await using session = await createSession(mock(), { vad: false });
    const { transport, caller } = memoryTransport();
    session.connect(transport);
    const heard: string[] = [];
    const done = session.converse((text) => {
      heard.push(text);
      return "Hello.";
    });
    caller.send(mock.samples("hello there"));
    caller.silence(200);
    await until(() => heard.length === 1, 3000, "turn");
    caller.hangup();
    await done;
    assert.deepEqual(heard, ["hello there"]);
  });

  test("say plays into the transport and waits for playback", async () => {
    await using session = await createSession(mock());
    const { transport, caller } = memoryTransport({ playback: "manual" });
    session.connect(transport);
    let finished = false;
    const said = session.say`Hi, I'm listening.`.then((r) => {
      finished = true;
      return r;
    });
    await until(() => transport.written() > 0, 3000, "audio queued");
    await tick(20);
    assert.equal(finished, false);
    caller.listen();
    const result = await said;
    assert.equal(result.ok, true);
    assert.equal(result.text, "Hi, I'm listening.");
  });

  test("closing the session ends converse", async () => {
    const session = await createSession(mock());
    const { transport } = memoryTransport();
    session.connect(transport);
    const done = session.converse(() => "hi");
    await session.close();
    await done;
    assert.equal(session.state, "closed");
  });
});
