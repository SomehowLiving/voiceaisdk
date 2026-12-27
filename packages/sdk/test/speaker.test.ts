import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { createSession, memoryTransport, type SessionOptions, type SpeakerModel, type VoiceIsolator } from "../src/index.ts";
import { concatPcm } from "../src/audio/pcm.ts";
import { loadModel } from "../src/device/onnx.ts";
import { speakerFeatures, whisperFeatures } from "../src/device/features.ts";
import { isolator, smartTurn, voiceprint } from "../src/device/index.ts";
import { createProvider } from "../src/provider/index.ts";
import { mock } from "../src/providers/mock.ts";
import { MainSpeaker, SpeakerWatch, type Strictness } from "../src/speaker.ts";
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
const quieter = (pcm: Int16Array, db: number) => pcm.map((s) => s * 10 ** (-db / 20));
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

/** Removes every other voice once it knows the caller, by pitch. `fail`: breaks after that many pieces. */
function byPitchIsolator(fail = Infinity) {
  const samples: (Int16Array | undefined)[] = [];
  let closed = 0;
  const model: VoiceIsolator = {
    open: async () => {
      let rest: Int16Array = new Int16Array(0);
      return {
        async enroll(sample) {
          samples.push(sample);
        },
        async process(pcm) {
          if (--fail < 0) throw new Error("out of memory");
          const all = concatPcm([rest, pcm]);
          const whole = all.length - (all.length % 640);
          rest = all.slice(whole);
          const out = all.slice(0, whole);
          for (let i = 0; samples.at(-1) && i < whole; i += 640) {
            const [alike] = await byPitch.embed(out.subarray(i, i + 640));
            if (alike < 0.5) out.fill(0, i, i + 640);
          }
          return out;
        },
        close: () => void closed++,
      };
    },
  };
  return { model, samples, closed: () => closed };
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

  test("strictness decides about remarks that are too short to be sure", async () => {
    const verdict = async (strictness: Strictness, hz: number, db = 0) => {
      const me = new MainSpeaker({ model: byPitch, strictness });
      for (let i = 0; i < 3; i++) await me.judge(voice(CALLER, 1500), context);
      const watch = new SpeakerWatch(16000, (p) => me.judge(p, context), () => me.known, () => {}, me.rules);
      watch.push(quieter(voice(hz, 500), db));
      await watch.end();
      return watch.who;
    };
    assert.equal(await verdict("strict", OTHER), "other");
    // From across the room.
    assert.equal(await verdict("balanced", OTHER, 16), "other");
    assert.equal(await verdict("relaxed", OTHER, 16), undefined);
    for (const strictness of ["relaxed", "balanced", "strict"] as const) assert.equal(await verdict(strictness, CALLER), undefined);
  });

  test("a short remark is not judged by what somebody else said before it", async () => {
    const me = new MainSpeaker({ model: byPitch, sample: voice(CALLER, 2000), strictness: "strict" });
    const watch = new SpeakerWatch(16000, (p) => me.judge(p, context), () => me.known, () => {}, me.rules);
    watch.recall(concatPcm([voice(CALLER, 1400), silence(600)]));
    // With an isolator, which left all of it.
    const remark = voice(OTHER, 500);
    watch.push(remark, remark.slice());
    await watch.end();
    assert.equal(watch.who, "other");
  });

  test("the same voice from further away counts for less, unless relaxed", async () => {
    const drop = async (strictness: Strictness, db: number) => {
      const me = new MainSpeaker({ model: byPitch, strictness });
      for (let i = 0; i < 3; i++) await me.judge(voice(CALLER, 1500), context);
      const quietly = { ...context, learn: false };
      return (await me.judge(voice(CALLER, 1500), quietly)) - (await me.judge(quieter(voice(CALLER, 1500), db), quietly));
    };
    assert.ok((await drop("relaxed", 20)) < 0.01);
    assert.ok((await drop("balanced", 6)) < 0.01);
    assert.ok((await drop("balanced", 20)) > 0.3);
    assert.ok((await drop("strict", 20)) > (await drop("balanced", 20)));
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

  test("a voice in between is the caller's at first, and not once the caller and somebody else are known", async () => {
    // Voiceprints given directly, by their angle from the caller's.
    let angle = 0;
    const model = { embed: async () => Float32Array.of(Math.cos(angle), Math.sin(angle)) };
    let me = new MainSpeaker({ model });
    const judge = (alike: number) => ((angle = Math.acos(alike)), me.judge(voice(CALLER, 1500), context));
    await judge(1);
    assert.ok((await judge(0.28)) > 0, "little is known of the caller yet");
    me = new MainSpeaker({ model });
    for (let i = 0; i < 12; i++) await judge(1);
    assert.ok((await judge(0.28)) < 0);
    assert.ok((await judge(0.4)) > 0);
    for (let i = 0; i < 6; i++) assert.ok((await judge(0)) < 0);
    assert.ok((await judge(0.4)) < 0, "more like the other person");
    assert.ok((await judge(0.95)) > 0);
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

async function call(options: SessionOptions = {}, stt = mock(), greeting?: string) {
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
  const reply = (text: string) => {
    asked.push(text);
    return "We open at nine and close at six every day. On Sundays we stay closed.";
  };
  const done = session.converse(Object.assign(reply, { greeting }));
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

  test("a caller who talks over the greeting is learned from it", async () => {
    const c = await call({ mainSpeaker: { model: byPitch } }, lengths(), "Hello, and welcome to the restaurant. How can I help you today?");
    await until(() => c.transport.written() > 16000, 3000, "the greeting");
    c.caller.listen(16000);
    await c.speak(concatPcm([voice(CALLER, 2500), silence(1000)]));
    await until(() => c.asked.length === 1, 3000, "the question");
    await c.speak(concatPcm([voice(OTHER, 2500), silence(1000)]));
    await until(() => c.ignored.length === 1, 3000, "the other voice");
    await c.finish();
    assert.deepEqual(c.ignored, ["speaker"]);
    assert.equal(c.asked.length, 1);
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
  await assert.rejects(createSession(mock(), { mainSpeaker: { model, strictness: "very" as never } }), /"relaxed", "balanced" or "strict"/);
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

describe("an isolator", () => {
  /** Both at once: the other voice, a little louder, covers the caller. */
  const both = (ms: number) => {
    const other = voice(OTHER, ms);
    return voice(CALLER, ms).map((s, i) => (i > other.length / 2 ? other[i] : s));
  };

  test("learns the caller's voice from the call, and more of it as they talk", async () => {
    const remover = byPitchIsolator();
    const { speak, finish, asked } = await call({ mainSpeaker: { model: byPitch, isolator: remover.model } }, lengths());
    await tick(5);
    await speak(concatPcm([voice(CALLER, 5000), silence(1200)]));
    await until(() => asked.length === 1);
    assert.ok(remover.samples.length >= 2, `${remover.samples.length} samples`);
    const sizes = remover.samples.map((s) => s!.length / 16);
    assert.ok(sizes[0] >= 1500 && sizes.at(-1)! > sizes[0], sizes.join());
    for (const sample of remover.samples) assert.ok((await byPitch.embed(sample!))[0] > 0.9);
    await finish();
    assert.equal(remover.closed(), 1);
  });

  test("removes somebody else from the caller's own turn", async () => {
    const remover = byPitchIsolator();
    const { speak, finish, asked } = await call({ mainSpeaker: { model: byPitch, sample: voice(CALLER, 2000), isolator: remover.model } }, lengths());
    await tick(5);
    await speak(concatPcm([silence(200), both(3000), silence(1200)]));
    await until(() => asked.length === 1);
    assert.match(asked[0], /^caller 1\.\d other 0$/);
    await finish();
  });

  test("a scrap that it leaves of somebody else is not answered", async () => {
    const remover = byPitchIsolator();
    // Lets the last half second of them through.
    const leaky: VoiceIsolator = {
      async open() {
        const stream = await remover.model.open();
        let at = 0;
        return { ...stream, process: async (pcm) => ((at += pcm.length) > 16000 * 2.5 ? pcm : stream.process(pcm)) };
      },
    };
    const { speak, finish, asked, ignored } = await call({ mainSpeaker: { model: byPitch, sample: voice(CALLER, 2000), isolator: leaky } }, lengths());
    await tick(5);
    await speak(concatPcm([silence(200), voice(OTHER, 2800), silence(1200)]));
    await until(() => ignored.length === 1);
    assert.deepEqual([asked, ignored], [[], ["speaker"]]);
    await speak(concatPcm([silence(3000), voice(CALLER, 600), silence(1200)]));
    await until(() => asked.length === 1);
    await finish();
  });

  test("that breaks leaves the call as it was without one", async () => {
    const remover = byPitchIsolator(20);
    const { speak, finish, asked, errors, ignored } = await call({ mainSpeaker: { model: byPitch, sample: voice(CALLER, 2000), isolator: remover.model } }, lengths());
    await tick(5);
    await speak(concatPcm([silence(200), voice(CALLER, 3000), silence(1200)]));
    await until(() => asked.length === 1);
    assert.match(asked[0], /^caller 3 other 0$/);
    await speak(concatPcm([voice(OTHER, 3000), silence(1200)]));
    await until(() => ignored.length === 1);
    assert.deepEqual(errors, ["mainSpeaker.isolator stopped working and is off for the rest of the call: out of memory"]);
    await finish();
  });

  test("gives back exactly what the model keeps, 10 ms later", async () => {
    const heads = { win: 320, hop: 160, window: 12, layers: 1, heads: 2, head_dim: 4, rope_base: 10000, null: [0, 0], states: [{ name: "s", shape: [1, 2] }] };
    const frames: number[] = [];
    class Tensor {
      readonly data: Float32Array;
      readonly dims: number[];
      constructor(_type: string, data: Float32Array, dims: number[]) {
        this.data = data;
        this.dims = dims;
      }
    }
    const names = ["yre", "yim", "k", "v", "s_out"];
    const ort = {
      Tensor,
      InferenceSession: {
        create: async () => ({
          inputNames: [],
          outputNames: names,
          async run(feeds: Record<string, Tensor>) {
            const count = feeds.re.dims[1];
            frames.push(count);
            const kept = { data: new Float32Array(count * 8) };
            return { yre: feeds.re, yim: feeds.im, k: kept, v: kept, s_out: feeds.s };
          },
        }),
      },
    };
    const folder = await mkdtemp(join(tmpdir(), "isolator-"));
    try {
      await writeFile(join(folder, "config.json"), JSON.stringify(heads));
      for (const name of ["step.onnx", "enroll.onnx"]) await writeFile(join(folder, name), "");
      const stream = await isolator({ model: folder, load: async () => ort as never }).open();
      const input = Int16Array.from({ length: 16000 }, (_, i) => 9000 * Math.sin(i / 7) + 5000 * Math.sin(i / 2.3));
      const parts: Int16Array[] = [];
      for (let i = 0; i < input.length; i += 1000) parts.push(await stream.process(input.subarray(i, i + 1000)));
      const out = concatPcm(parts);
      assert.ok(out.length >= input.length - 640);
      for (let i = 160; i < out.length; i++) assert.ok(Math.abs(out[i] - input[i - 160]) <= 1, `sample ${i}: ${out[i]} instead of ${input[i - 160]}`);
      assert.ok(Math.max(...frames) <= 8);
    } finally {
      await rm(folder, { recursive: true });
    }
  });

  test("must be a model", async () => {
    await assert.rejects(createSession(mock(), { mainSpeaker: { model: byPitch, isolator: {} as VoiceIsolator } }), /mainSpeaker.isolator needs a model/);
  });
});
