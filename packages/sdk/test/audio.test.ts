import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { StreamDecoder } from "../src/audio/input.ts";
import { decodeMulaw, encodeMulaw, linearToMulaw, mulawToLinear } from "../src/audio/mulaw.ts";
import { concatPcm, floatToPcm, pcmFromBytes, pcmToBytes, pcmToFloat } from "../src/audio/pcm.ts";
import { resample, Resampler } from "../src/audio/resample.ts";
import { decodeWav, encodeWav, parseWavHeader } from "../src/audio/wav.ts";
import { pcmChunks } from "../src/provider/index.ts";
import { tone } from "./helpers.ts";

describe("μ-law", () => {
  test("matches G.711 reference values", () => {
    assert.equal(linearToMulaw(0), 0xff);
    assert.equal(mulawToLinear(0xff), 0);
    assert.equal(mulawToLinear(0x7f), 0);
    assert.equal(linearToMulaw(32767), 0x80);
    assert.equal(linearToMulaw(-32768), 0x00);
    assert.equal(mulawToLinear(0x80), 32124);
    assert.equal(mulawToLinear(0x00), -32124);
  });

  test("round trip stays within the quantization step", () => {
    for (let s = -32768; s <= 32767; s += 37) {
      const back = mulawToLinear(linearToMulaw(s));
      const step = Math.max(8, Math.abs(s) / 16);
      assert.ok(Math.abs(back - s) <= step, `${s} -> ${back}`);
    }
    const pcm = tone(50, 8000);
    assert.equal(decodeMulaw(encodeMulaw(pcm)).length, pcm.length);
  });
});

describe("PCM helpers", () => {
  test("bytes round trip, including unaligned input", () => {
    const pcm = Int16Array.from([0, 1, -1, 32767, -32768, 1234]);
    const bytes = pcmToBytes(pcm);
    assert.deepEqual(pcmFromBytes(bytes), pcm);
    const unaligned = new Uint8Array(bytes.length + 1).subarray(1);
    unaligned.set(bytes);
    assert.deepEqual(pcmFromBytes(unaligned), pcm);
  });

  test("float conversion clamps and keeps sign", () => {
    assert.deepEqual(floatToPcm(Float32Array.from([0, 1, -1, 2, -2])), Int16Array.from([0, 32767, -32768, 32767, -32768]));
    assert.ok(Math.abs(pcmToFloat(Int16Array.from([16384]))[0] - 0.5) < 1e-6);
  });

  test("pcmChunks realigns odd byte boundaries", async () => {
    const pcm = Int16Array.from([100, -200, 300, -400]);
    const bytes = pcmToBytes(pcm);
    async function* split() {
      yield bytes.subarray(0, 3);
      yield bytes.subarray(3, 4);
      yield bytes.subarray(4, 7);
      yield bytes.subarray(7);
    }
    const out: Int16Array[] = [];
    for await (const chunk of pcmChunks(split())) out.push(chunk);
    assert.deepEqual(concatPcm(out), pcm);
  });
});

describe("Resampler", () => {
  const zeroCrossings = (pcm: Int16Array) => {
    let count = 0;
    for (let i = 1; i < pcm.length; i++) if ((pcm[i - 1] < 0) !== (pcm[i] < 0)) count++;
    return count;
  };

  for (const [from, to] of [
    [48000, 16000],
    [16000, 8000],
    [8000, 16000],
    [16000, 24000],
    [24000, 16000],
  ]) {
    test(`${from} → ${to} keeps length ratio and pitch`, () => {
      const input = tone(1000, from, 440);
      const output = resample(input, from, to);
      assert.ok(Math.abs(output.length - to) <= 2, `length ${output.length}`);
      // 440 Hz has 880 zero crossings per second at any sample rate (allow 1% for the filter's start-up).
      assert.ok(Math.abs(zeroCrossings(output) - 880) <= 9, `crossings ${zeroCrossings(output)}`);
    });
  }

  test("chunked processing equals one-shot processing", () => {
    const input = tone(500, 48000, 300);
    const whole = new Resampler(48000, 16000).process(input);
    const streaming = new Resampler(48000, 16000);
    const parts: Int16Array[] = [];
    for (let offset = 0; offset < input.length; offset += 777) parts.push(streaming.process(input.subarray(offset, offset + 777)));
    assert.deepEqual(concatPcm(parts), whole);
  });

  test("filters content above the new Nyquist frequency", () => {
    // 7 kHz cannot exist at 8 kHz sampling; without filtering it would alias to 1 kHz.
    const output = resample(tone(500, 48000, 7000), 48000, 8000);
    const peak = output.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    assert.ok(peak < 1500, `aliased peak ${peak}`);
  });
});

describe("WAV", () => {
  test("encode and decode round trip", () => {
    const pcm = tone(100, 24000);
    const decoded = decodeWav(encodeWav(pcm, 24000));
    assert.equal(decoded.sampleRate, 24000);
    assert.deepEqual(decoded.pcm, pcm);
  });

  test("mixes stereo down to mono", () => {
    const wav = encodeWav(Int16Array.from([1000, 3000, -1000, -3000]), 8000);
    const view = new DataView(wav.buffer);
    view.setUint16(22, 2, true); // channels
    view.setUint16(32, 4, true); // block align
    const { pcm } = decodeWav(wav);
    assert.deepEqual(pcm, Int16Array.from([2000, -2000]));
  });

  test("rejects unsupported formats", () => {
    const wav = encodeWav(Int16Array.from([1, 2]), 8000);
    new DataView(wav.buffer).setUint16(20, 2, true); // ADPCM
    assert.throws(() => parseWavHeader(wav), { code: "invalid_audio" });
  });

  test("stream decoder handles a header split across chunks", () => {
    const pcm = tone(50, 16000);
    const wav = encodeWav(pcm, 16000);
    const decoder = new StreamDecoder({ encoding: "pcm16", sampleRate: 8000 });
    const parts: Int16Array[] = [];
    for (let offset = 0; offset < wav.length; offset += 7) parts.push(decoder.push(wav.subarray(offset, offset + 7)));
    assert.equal(decoder.sampleRate, 16000);
    assert.deepEqual(concatPcm(parts), pcm);
  });

  test("stream decoder reads raw μ-law with the session format", () => {
    const pcm = tone(20, 8000);
    const decoder = new StreamDecoder({ encoding: "mulaw", sampleRate: 8000 });
    const out = decoder.push(encodeMulaw(pcm));
    assert.equal(out.length, pcm.length);
  });
});
