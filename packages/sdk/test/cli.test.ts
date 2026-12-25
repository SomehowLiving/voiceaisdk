import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { doctor } from "../src/cli/doctor.ts";
import { acceptWebSocket } from "../src/cli/socket.ts";
import { startTalk } from "../src/cli/talk.ts";
import type { SocketLike } from "../src/util/socket.ts";

const KEYS = ["DEEPGRAM", "CARTESIA", "ELEVENLABS", "ASSEMBLYAI", "OPENAI", "GROQ", "SARVAM"].map((name) => `${name}_API_KEY`);
const saved = new Map([...KEYS, "TALK_MODEL", "VOICE_MODELS_DIR"].map((name) => [name, process.env[name]]));
before(() => saved.forEach((_, name) => delete process.env[name]));
after(() => saved.forEach((value, name) => value === undefined || (process.env[name] = value)));

// The commands run on Node: Bun's copy of node:http does not hand over the socket of an upgrade.
const onNode = "Bun" in globalThis ? describe.skip : describe;

onNode("the WebSocket server", () => {
  async function serve(onSocket: (socket: SocketLike) => void) {
    const server = createServer();
    server.on("upgrade", (request, stream, head) => {
      const socket = acceptWebSocket(request, stream, head);
      if (socket) onSocket(socket);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { server, port: (server.address() as AddressInfo).port };
  }

  test("exchanges text and binary messages of every size, and closes", async () => {
    const { server, port } = await serve((socket) => {
      socket.on!("message", ((data: string | Uint8Array, binary: boolean) => socket.send(binary ? data : `echo ${data as string}`)) as never);
    });
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    client.binaryType = "arraybuffer";
    const got: (string | ArrayBuffer)[] = [];
    const sent = [0, 1, 125, 126, 70_000].map((size) => new Uint8Array(randomBytes(size)));
    await new Promise<void>((resolve, reject) => {
      client.onerror = () => reject(new Error("the socket failed"));
      client.onopen = () => {
        client.send("नमस्ते");
        for (const bytes of sent) client.send(bytes);
      };
      client.onmessage = ({ data }) => got.push(data) === sent.length + 1 && resolve();
    });
    assert.equal(got[0], "echo नमस्ते");
    sent.forEach((bytes, i) => assert.deepEqual(new Uint8Array(got[i + 1] as ArrayBuffer), bytes));
    const closed = new Promise<number>((resolve) => (client.onclose = ({ code }) => resolve(code)));
    client.close(1000);
    assert.equal(await closed, 1000);
    server.close();
  });

  test("tells the client when the server closes", async () => {
    const { server, port } = await serve((socket) => socket.close(1000));
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    assert.equal(await new Promise((resolve) => (client.onclose = ({ code }) => resolve(code))), 1000);
    server.close();
  });
});

onNode("talk", () => {
  test("serves the page to this computer only, and nothing outside the SDK", async () => {
    const { server } = await startTalk({ port: 4987, log: () => {} });
    const get = (path: string, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        request({ host: "127.0.0.1", port: 4987, path, headers }, (response) => {
          let body = "";
          response.on("data", (data) => (body += data)).on("end", () => resolve({ status: response.statusCode!, body }));
        }).on("error", reject).on("upgrade", (response, socket) => (socket.destroy(), resolve({ status: response.statusCode!, body: "" }))).end();
      });
    try {
      assert.match((await get("/")).body, /<title>/);
      const setup = JSON.parse((await get("/setup")).body);
      assert.equal(setup.model, undefined);
      assert.equal(setup.listen.en[0].title, "Deepgram");
      assert.match(setup.listen.en[0].ready, /DEEPGRAM_API_KEY/);
      // Another website, by name or through DNS that points here.
      assert.equal((await get("/setup", { Host: "evil.example:4987" })).status, 403);
      const upgrade = { Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "x" };
      assert.equal((await get("/voice", { ...upgrade, Origin: "http://evil.example" })).status, 403);
      assert.equal((await get("/voice", upgrade)).status, 403);
      for (const path of ["/sdk/../package.json", "/sdk/%2e%2e/package.json", "/sdk/..%2f..%2fpackage.js", "/sdk//etc/passwd.js", "/nothing"]) {
        assert.equal((await get(path)).status, 404, path);
      }
    } finally {
      server.close();
    }
  });
});

describe("doctor", () => {
  test("names the missing keys and fails when nothing can talk", async () => {
    const lines: string[] = [];
    const works = await doctor({ log: (line) => lines.push(line) });
    const text = lines.join("\n");
    assert.match(text, /Deepgram\s+no DEEPGRAM_API_KEY$/m);
    assert.match(text, /none: set GROQ_API_KEY/);
    if (!works) assert.match(text, /Nothing can hold a conversation yet/);
  });
});
