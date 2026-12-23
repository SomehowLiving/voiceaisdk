import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { decodeMulaw, encodeMulaw } from "../src/audio/mulaw.ts";
import { pcmFromBytes, pcmToBytes } from "../src/audio/pcm.ts";
import { createSession } from "../src/index.ts";
import { mock } from "../src/providers/mock.ts";
import { twilioMediaStream } from "../src/transports/twilio.ts";
import { webSocketAudio } from "../src/transports/ws.ts";
import { decodeBase64, encodeBase64 } from "../src/util/socket.ts";
import { FakeSocket, silence, tick, tone, until } from "./helpers.ts";

const media = (pcm8k: Int16Array) => JSON.stringify({ event: "media", streamSid: "MZ1", media: { track: "inbound", payload: encodeBase64(encodeMulaw(pcm8k)) } });

describe("twilioMediaStream", () => {
  test("decodes inbound μ-law and resolves the call details", async () => {
    const socket = new FakeSocket();
    const transport = twilioMediaStream(socket);
    socket.receive(JSON.stringify({ event: "connected", protocol: "Call", version: "1.0.0" }));
    socket.receive(
      JSON.stringify({
        event: "start",
        streamSid: "MZ1",
        start: { streamSid: "MZ1", callSid: "CA1", accountSid: "AC1", customParameters: { caller: "+15550100" } },
      }),
    );
    assert.deepEqual(await transport.call, { streamSid: "MZ1", callSid: "CA1", accountSid: "AC1", customParameters: { caller: "+15550100" } });
    const sent = tone(20, 8000);
    socket.receive(media(sent));
    const iterator = transport.input[Symbol.asyncIterator]();
    const { value } = await iterator.next();
    assert.equal(value!.length, 160);
    assert.deepEqual(value, decodeMulaw(encodeMulaw(sent)));
  });

  test("audio queued before start is sent once the stream starts, followed by a mark", () => {
    const socket = new FakeSocket();
    const transport = twilioMediaStream(socket);
    transport.play(tone(100, 8000));
    assert.equal(socket.sent.length, 0);
    socket.receive(JSON.stringify({ event: "start", start: { streamSid: "MZ9", callSid: "CA9" } }));
    const [audio, mark] = socket.json();
    assert.equal(audio.event, "media");
    assert.equal(audio.streamSid, "MZ9");
    assert.equal(decodeBase64((audio.media as { payload: string }).payload).length, 800);
    assert.equal(mark.event, "mark");
  });

  test("marks advance playback; clear drops queued audio and ignores stale marks", async () => {
    const socket = new FakeSocket();
    const transport = twilioMediaStream(socket);
    socket.receive(JSON.stringify({ event: "start", start: { streamSid: "MZ1" } }));
    transport.play(silence(2000, 8000));
    const mark = socket.json().find((m) => m.event === "mark")!.mark as { name: string };
    socket.receive(JSON.stringify({ event: "mark", streamSid: "MZ1", mark }));
    assert.equal(transport.played(), 16000);
    transport.play(silence(2000, 8000));
    transport.clear();
    assert.equal(socket.json().at(-1)!.event, "clear");
    const stale = socket.json().filter((m) => m.event === "mark").at(-1)!.mark;
    socket.receive(JSON.stringify({ event: "mark", streamSid: "MZ1", mark: stale }));
    assert.ok(transport.played() < 16000 + 8000, "a mark from before the clear must not count");
    assert.equal(transport.written(), transport.played());
  });

  test("dtmf and stop", async () => {
    const socket = new FakeSocket();
    const transport = twilioMediaStream(socket);
    const digits: string[] = [];
    transport.onDtmf((d) => digits.push(d));
    socket.receive(JSON.stringify({ event: "dtmf", dtmf: { track: "inbound_track", digit: "5" } }));
    socket.receive(JSON.stringify({ event: "stop", stop: {} }));
    assert.deepEqual(digits, ["5"]);
    const chunks: Int16Array[] = [];
    for await (const chunk of transport.input) chunks.push(chunk);
    assert.equal(chunks.length, 0);
  });

  test("a phone conversation end to end, with barge-in", async () => {
    const socket = new FakeSocket();
    const transport = twilioMediaStream(socket);
    socket.receive(JSON.stringify({ event: "start", start: { streamSid: "MZ1", callSid: "CA1" } }));
    await using session = await createSession(mock({ transcripts: ["I'd like a table for two", "never mind"] }));
    session.connect(transport);
    const interrupts: string[] = [];
    session.on("interrupt", (e) => interrupts.push(e.heard));
    const done = session.converse((text) =>
      text === "never mind" ? "Okay." : "Sure. What time would you like the table? We have space at six and at eight.",
    );
    const say = (ms: number) => {
      for (let t = 0; t < ms; t += 20) socket.receive(media(tone(20, 8000)));
    };
    const quiet = (ms: number) => {
      for (let t = 0; t < ms; t += 20) socket.receive(media(silence(20, 8000)));
    };
    say(600);
    quiet(900);
    await until(() => socket.json().some((m) => m.event === "media"), 3000, "reply audio");
    await tick(150);
    say(400);
    quiet(900);
    await until(() => session.history.length === 4, 5000, "second turn");
    socket.receive(JSON.stringify({ event: "stop", stop: {} }));
    await done;
    assert.equal(socket.json().filter((m) => m.event === "clear").length, 1);
    assert.equal(interrupts.length, 1);
    assert.equal(session.history[1].interrupted, true);
    assert.ok(session.history[1].text.length < "Sure. What time would you like the table?".length);
    assert.deepEqual(session.history[2], { role: "user", text: "never mind" });
  });
});

describe("webSocketAudio", () => {
  test("binary PCM in and out, marks and clear", async () => {
    const socket = new FakeSocket();
    const transport = webSocketAudio(socket, { sampleRate: 16000 });
    assert.equal(socket.binaryType, "arraybuffer");
    const pcm = tone(20);
    const bytes = pcmToBytes(pcm);
    socket.receive(bytes.subarray(0, 101));
    socket.receive(bytes.subarray(101));
    const iterator = transport.input[Symbol.asyncIterator]();
    const first = (await iterator.next()).value!;
    const second = (await iterator.next()).value!;
    assert.deepEqual(Int16Array.from([...first, ...second]), pcm);

    transport.play(silence(1000));
    assert.deepEqual(pcmFromBytes(socket.binary()[0]).length, 16000);
    const mark = socket.json().find((m) => m.type === "mark")!;
    socket.receive(JSON.stringify({ type: "mark", id: mark.id }));
    assert.equal(transport.played(), 16000);

    transport.play(silence(1000));
    transport.clear();
    assert.deepEqual(socket.json().at(-1), { type: "clear" });
    assert.equal(transport.written(), transport.played());

    socket.receive(JSON.stringify({ type: "hangup" }));
    assert.equal((await iterator.next()).done, true);
  });

  test("works with sockets that use on() and isBinary, like the ws package", async () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const socket = {
      sent: [] as unknown[],
      send(data: unknown) {
        this.sent.push(data);
      },
      close() {},
      on(event: string, fn: (...args: unknown[]) => void) {
        handlers.set(event, fn);
      },
      off() {},
    };
    const transport = webSocketAudio(socket);
    handlers.get("message")!(Buffer.from(pcmToBytes(tone(10))), true);
    handlers.get("message")!(Buffer.from(JSON.stringify({ type: "hangup" })), false);
    const chunks: Int16Array[] = [];
    for await (const chunk of transport.input) chunks.push(chunk);
    assert.equal(chunks[0].length, 160);
  });

  test("Bun-style sockets are fed with receive() and disconnect()", async () => {
    const socket = { send() {}, close() {} };
    const transport = webSocketAudio(socket);
    transport.receive(pcmToBytes(tone(10)).buffer as ArrayBuffer);
    transport.disconnect();
    const chunks: Int16Array[] = [];
    for await (const chunk of transport.input) chunks.push(chunk);
    assert.equal(chunks.length, 1);
  });
});
