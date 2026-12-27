import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { createSession, memoryTransport, type SessionOptions, type SpeakerModel } from "../src/index.ts";
import { concatPcm } from "../src/audio/pcm.ts";
import { loadModel } from "../src/device/onnx.ts";
import { speakerFeatures, whisperFeatures } from "../src/device/features.ts";
import { smartTurn, voiceprint } from "../src/device/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { mock } from "../src/providers/mock.ts";
import { MainSpeaker, SpeakerWatch } from "../src/speaker.ts";
import { silence, tick, tone, until } from "./helpers.ts";

const CALLER = 200;
const OTHER = 1000;

/** Tells voices apart by pitch. How alike two are falls evenly with how much of the audio is somebody else. */
const byPitch: SpeakerModel = {
  async embed(pcm) {
    let crossings = 0;
    let voiced = 0;
    for (let i = 1; i < pcm.length; i++) {
      if (pcm[i - 1] < 0 !== pcm[i] < 0) crossings++;
      if (pcm[i]) voiced++;
    }
    const alike = 1 - Math.max(0, Math.min(1, ((crossings / 2) * (16000 / voiced) - CALLER) / (OTHER - CALLER)));
    return Float32Array.of(alike, Math.sqrt(1 - alike ** 2));
  },
};

/** Syllables, because voice activity detection takes a steady tone for background noise. */
const voice = (hz: number, ms: number) => tone(ms, 16000, hz).map((s, i) => (i % 4800 < 4000 ? s : 0));
const context = { learn: true, now: 1000, agentAt: 0 };

async function follow(me: MainSpeaker, pcm: Int16Array, afterOther = false) {
  const changes: [string, number][] = [];
  const watch = new SpeakerWatch(16000, (p) => me.judge(p, context), () => me.known, (who, at) => changes.push([who, at / 16]));
  for (let i = 0; i < pcm.length; i += 320) {
    watch.push(pcm.subarray(i, i + 320));
    await new Promise((resolve) => setImmediate(resolve));
  }
  await watch.end(afterOther);
  return changes;
}

describe("telling voices apart", () => {
  test("the first clear voice is the caller, and others are not", async () => {
    const me = new MainSpeaker({ model: byPitch });
    assert.equal(me.known, false);
    assert.deepEqual(await follow(me, voice(CALLER, 2000)), [["caller", 0]]);
    assert.deepEqual(await follow(me, voice(OTHER, 2000)), [["other", 0]]);
    assert.deepEqual(await follow(me, voice(CALLER, 2000)), [["caller", 0]]);
  });

  test("too little speech to tell gets no verdict", async () => {
    const me = new MainSpeaker({ model: byPitch, sample: voice(CALLER, 2000) });
    assert.deepEqual(await follow(me, voice(OTHER, 600)), []);
  });

  test("right after somebody else, a scrap of the same voice is theirs too", async () => {
    const me = new MainSpeaker({ model: byPitch, sample: voice(CALLER, 2000) });
    assert.deepEqual(await follow(me, voice(OTHER, 600), true), [["other", 0]]);
    assert.deepEqual(await follow(me, voice(CALLER, 600), true), []);
  });

  test("a sample settles who the caller is", async () => {
    const me = new MainSpeaker({ model: byPitch, sample: voice(CALLER, 2000) });
    assert.deepEqual(await follow(me, voice(OTHER, 2000)), [["other", 0]]);
  });

  test("a change of voice is found where it happens", async () => {
    const me = new MainSpeaker({ model: byPitch, sample: voice(CALLER, 2000) });
    const changes = await follow(me, concatPcm([voice(CALLER, 3000), silence(200), voice(OTHER, 3000)]));
    assert.deepEqual(changes.map((c) => c[0]), ["caller", "other"]);
    assert.ok(Math.abs(changes[1][1] - 3100) < 150, `changed at ${changes[1][1]} ms`);
  });

  test("a new voice is accepted after a long absence, and the first caller stays", async () => {
    const me = new MainSpeaker({ model: byPitch });
    const judge = (hz: number, now: number, agentAt = 0, learn = true) => me.judge(voice(hz, 1500), { learn, now, agentAt });
    await judge(CALLER, 1000);
    assert.ok((await judge(OTHER, 20_000)) < 0);
    assert.ok((await judge(OTHER, 40_000, 39_000)) < 0, "the agent was talking, so the caller was not away");
    assert.ok((await judge(OTHER, 40_000, 0, false)) < 0, "this may be the agent's own voice");
    assert.ok((await judge(OTHER, 40_000)) > 0);
    assert.ok((await judge(CALLER, 41_000)) > 0);
  });
});

async function call(options: SessionOptions = {}, stt = mock()) {
  const session = await createSession({ stt, tts: mock() }, { mainSpeaker: { model: byPitch, sample: voice(CALLER, 2000) }, ...options });
  const { transport, caller } = memoryTransport({ playback: "manual" });
  session.connect(transport);
  const asked: string[] = [];
  const ignored: string[] = [];
  const said: string[] = [];
  const errors: string[] = [];
  session.on("ignored", (e) => ignored.push(e.reason));
  session.on("transcript", (e) => said.push(e.text));
  session.on("error", (e) => errors.push(e.message));
  const done = session.converse((text) => {
    asked.push(text);
    return "We open at nine and close at six every day. On Sundays we stay closed.";
  });
  const finish = async () => {
    caller.hangup();
    await done;
    await session.close();
  };
  /** In small pieces, as a microphone would send it. */
  const speak = async (pcm: Int16Array) => {
    for (let i = 0; i < pcm.length; i += 1600) {
      caller.send(pcm.slice(i, i + 1600));
      await tick(1);
    }
  };
  return { session, transport, caller, asked, ignored, said, errors, speak, finish };
}

/** Transcribes to how long the caller and the other voice are heard, in seconds. */
const lengths = () =>
  createProvider({
    name: "lengths",
    capabilities: {},
    async transcribe(audio) {
      let caller = 0;
      let other = 0;
      for (let i = 0; i + 1600 <= audio.length; i += 1600) {
        const piece = audio.subarray(i, i + 1600);
        if (!piece.some((s) => Math.abs(s) > 500)) continue;
        if ((await byPitch.embed(piece))[0] < 0.5) other++;
        else caller++;
      }
      return { text: `caller ${caller / 10} other ${other / 10}` };
    },
  });

/** Three seconds of the caller, give or take the moment of the change. */
function mostly(text: string) {
  const [, caller, other] = /caller (\S+) other (\S+)/.exec(text)!.map(Number);
  assert.ok(caller >= 2 && other <= 0.4, text);
}

describe("mainSpeaker in a call", () => {
  test("answers the caller and ignores somebody else", async () => {
    const c = await call({}, lengths());
    await c.speak(concatPcm([voice(OTHER, 2000), silence(1000)]));
    await until(() => c.ignored.length === 1, 3000, "the other voice");
    await c.speak(concatPcm([voice(CALLER, 2000), silence(1000)]));
    await until(() => c.asked.length === 1, 3000, "the question");
    await c.finish();
    assert.match(c.asked.join(), /^caller \S+ other 0$/);
    assert.deepEqual(c.ignored, ["speaker"]);
    assert.deepEqual(c.said, c.asked);
  });

  test("somebody else does not stop the agent, but the caller does", async () => {
    const c = await call({}, lengths());
    await c.speak(concatPcm([voice(CALLER, 2000), silence(1000)]));
    await until(() => c.transport.written() > 16000, 3000, "the reply");
    c.caller.listen(16000);
    await c.speak(concatPcm([voice(OTHER, 2500), silence(1000)]));
    await until(() => c.ignored.length === 1, 3000, "the other voice");
    assert.equal(c.caller.clears, 0);
    await c.speak(concatPcm([voice(CALLER, 2000), silence(1000)]));
    await until(() => c.caller.clears === 1, 3000, "the interruption");
    await c.finish();
  });

  test("the caller's turn ends when somebody else goes on talking", async () => {
    const c = await call({}, lengths());
    await c.speak(concatPcm([voice(CALLER, 3000), voice(OTHER, 3000)]));
    await until(() => c.asked.length === 1, 3000, "an answer before anybody pauses");
    mostly(c.asked[0]);
    await c.finish();
  });

  test("the caller is heard when they start while somebody else is talking", async () => {
    const c = await call({}, lengths());
    await c.speak(concatPcm([voice(OTHER, 3000), silence(200), voice(CALLER, 3000), silence(1000)]));
    await until(() => c.asked.length === 1, 3000, "the question");
    mostly(c.asked[0]);
    await c.finish();
  });

  test("a word too short to tell counts as the caller's", async () => {
    const c = await call();
    c.caller.send(mock.samples("yes"));
    c.caller.silence(1000);
    await until(() => c.asked.length === 1, 3000, "the answer");
    await c.finish();
    assert.deepEqual(c.asked, ["yes"]);
  });

  test("a model that fails is reported once, and everybody is heard again", async () => {
    const model: SpeakerModel = { embed: () => Promise.reject(new Error("no memory")) };
    const c = await call({ mainSpeaker: { model } }, lengths());
    await c.speak(concatPcm([voice(CALLER, 2000), silence(1000), voice(OTHER, 2000), silence(1000)]));
    await until(() => c.said.length === 2, 3000, "both voices");
    await c.finish();
    assert.equal(c.errors.length, 1);
    assert.match(c.errors[0], /mainSpeaker stopped working.*no memory/);
  });
});

describe("endOfTurn", () => {
  const listen = async (p: number, text = "What are your hours") => {
    const heard: number[] = [];
    const c = await call({ mainSpeaker: undefined, vad: { unfinishedMs: 400 }, endOfTurn: { finished: async (pcm) => (heard.push(pcm.length / 16), p) } });
    c.caller.send(mock.samples(text));
    c.caller.silence(1000);
    await tick(200);
    const early = c.asked.length;
    await until(() => c.asked.length === 1, 3000, "the answer");
    await c.finish();
    return { early, heard };
  };

  test("waits when the caller does not sound finished", async () => {
    assert.equal((await listen(0.1)).early, 0);
    const { early, heard } = await listen(0.9);
    assert.equal(early, 1);
    assert.equal(heard.length, 1);
  });

  test("words that promise more are still waited for", async () => {
    assert.equal((await listen(0.9, "My order number is")).early, 0);
  });
});

test("options that cannot work are refused", async () => {
  const model = byPitch;
  await assert.rejects(createSession(mock(), { mainSpeaker: { model }, vad: false }), /vad: false/);
  await assert.rejects(createSession(mock(), { mainSpeaker: {} as never }), /voiceprint/);
  await assert.rejects(createSession(mock(), { mainSpeaker: { model, threshold: 2 } }), /between 0 and 1/);
  await assert.rejects(createSession(mock(), { endOfTurn: {} as never }), /smartTurn/);
});

test("the models get the input they were trained on", async () => {
  const shapes: string[] = [];
  const load = async () => ({
    InferenceSession: {
      create: async () => ({ inputNames: ["in"], outputNames: ["out"], run: async (feeds: Record<string, unknown>) => (shapes.push(String((feeds.in as { dims: number[] }).dims)), { out: { data: Float32Array.of(0.75) } }) }),
    },
    Tensor: class {
      dims: number[];
      constructor(_type: string, _data: unknown, dims: number[]) {
        this.dims = dims;
      }
    },
  });
  const options = { model: new Uint8Array(1), load: load as never };
  assert.equal(await smartTurn(options).finished(voice(CALLER, 1000)), 0.75);
  await voiceprint(options).embed(voice(CALLER, 1000));
  assert.deepEqual(shapes, ["1,80,800", "1,98,80"]);

  // A tone peaks in the mel band of its pitch, whatever its length.
  const peak = (at: (m: number) => number) => Array.from({ length: 80 }, (_, m) => at(m)).reduce((best, v, m, all) => (v > all[best] ? m : best), 0);
  const mel = whisperFeatures(voice(OTHER, 1000), 8);
  assert.equal(peak((m) => mel.data[m * mel.frames + 750]), 26);
  const { data, frames } = speakerFeatures(concatPcm([voice(CALLER, 500), voice(OTHER, 500)]));
  assert.equal(peak((m) => data[(frames - 10) * 80 + m]), 27);
});

test("a cached model is downloaded once", async () => {
  let requests = 0;
  const server = createServer((_, response) => (requests++, response.end(Buffer.from([1, 2, 3]))));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const folder = await mkdtemp(join(tmpdir(), "voice-model-"));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/some/model.onnx?download=1`;
    for (let i = 0; i < 2; i++) assert.deepEqual([...(await loadModel("test", url, join(folder, "models")))], [1, 2, 3]);
    assert.equal(requests, 1);
    assert.deepEqual(await readdir(join(folder, "models")), ["model.onnx"]);
  } finally {
    server.close();
    await rm(folder, { recursive: true });
  }
});
